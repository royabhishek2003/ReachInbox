import { redisBullmqClient } from "../bullMQ/config.bullmq.js";
import { SlackNotificationService } from "../slack/slack.service.js";

export interface RateLimitCheckResult {
  allowed: boolean;
  windowStart: number;
  slotIndex: number;
  targetTime: number;
  maxPerHour: number;
}

const LUA_HOURLY_LIMITER = `
local prefix = ARGV[1]
local currentWindow = tonumber(ARGV[2])
local maxLimit = tonumber(ARGV[3])
local windowDuration = tonumber(ARGV[4]) or 3600000

local currentKey = prefix .. currentWindow
local currentCount = redis.call('INCR', currentKey)
if currentCount == 1 then
  redis.call('EXPIRE', currentKey, 86400)
end

if currentCount <= maxLimit then
  return { 1, tostring(currentWindow), currentCount }
end

-- Current hour is exhausted. Search next available hour window (up to 168 hours = 1 week)
for k = 1, 168 do
  local nextWindow = currentWindow + (k * windowDuration)
  local nextKey = prefix .. nextWindow
  local count = redis.call('INCR', nextKey)
  if count == 1 then
    redis.call('EXPIRE', nextKey, 86400)
  end
  if count <= maxLimit then
    return { 0, tostring(nextWindow), count }
  end
end

local fallbackWindow = currentWindow + windowDuration
return { 0, tostring(fallbackWindow), 1 }
`;

export class HourlyLimiter {
  private static readonly KEY_PREFIX = "mailq:hourly-window:";
  private static readonly WINDOW_DURATION_MS = 3600000; // 1 hour

  /**
   * Returns the configured maximum emails allowed per hour window.
   */
  public static getMaxPerHour(): number {
    const parsed = parseInt(process.env.MAX_EMAILS_PER_HOUR || "100", 10);
    return isNaN(parsed) || parsed <= 0 ? 100 : parsed;
  }

  /**
   * Check if the current hour window has capacity.
   * If yes, acquires a slot in the current hour.
   * If no, atomically allocates a slot in the next available hour window
   * while preserving FIFO queue order.
   */
  public static async checkAndAcquire(senderEmail?: string): Promise<RateLimitCheckResult> {
    const maxPerHour = this.getMaxPerHour();
    const now = Date.now();
    const currentWindow = Math.floor(now / this.WINDOW_DURATION_MS) * this.WINDOW_DURATION_MS;

    try {
      const res = (await redisBullmqClient.eval(
        LUA_HOURLY_LIMITER,
        0,
        this.KEY_PREFIX,
        currentWindow.toString(),
        maxPerHour.toString(),
        this.WINDOW_DURATION_MS.toString()
      )) as [number, string, number];

      const allowed = res[0] === 1;
      const windowStart = parseInt(res[1], 10);
      const slotIndex = res[2];

      let targetTime = now;
      if (!allowed) {
        // Space out rescheduled jobs in the target hour window to preserve order
        // and avoid a thundering herd at window start
        const slotSpacingMs = Math.min(2000, Math.floor(this.WINDOW_DURATION_MS / maxPerHour));
        targetTime = windowStart + (slotIndex - 1) * slotSpacingMs;

        // Notify Slack (safe, non-blocking, no crash if not connected)
        SlackNotificationService.notifyRateLimitReached({
          senderEmail,
          limit: maxPerHour,
          hourWindow: windowStart,
        }).catch(() => {});
      }

      return {
        allowed,
        windowStart,
        slotIndex,
        targetTime,
        maxPerHour,
      };
    } catch (err) {
      console.warn("[HourlyLimiter] Redis error checking rate limit, failing open:", err);
      return {
        allowed: true,
        windowStart: currentWindow,
        slotIndex: 1,
        targetTime: now,
        maxPerHour,
      };
    }
  }

  /**
   * Allocate a slot in the next available hour window (e.g. after an SMTP 421/quota error).
   */
  public static async findNextWindowSlot(senderEmail?: string): Promise<RateLimitCheckResult> {
    const maxPerHour = this.getMaxPerHour();
    const now = Date.now();
    const currentWindow = Math.floor(now / this.WINDOW_DURATION_MS) * this.WINDOW_DURATION_MS;
    const nextWindow = currentWindow + this.WINDOW_DURATION_MS;

    try {
      const nextKey = `${this.KEY_PREFIX}${nextWindow}`;
      const count = await redisBullmqClient.incr(nextKey);
      if (count === 1) {
        await redisBullmqClient.expire(nextKey, 86400);
      }

      const slotSpacingMs = Math.min(2000, Math.floor(this.WINDOW_DURATION_MS / maxPerHour));
      const targetTime = nextWindow + (count - 1) * slotSpacingMs;

      // Notify Slack
      SlackNotificationService.notifyRateLimitReached({
        senderEmail,
        limit: maxPerHour,
        hourWindow: nextWindow,
      }).catch(() => {});

      return {
        allowed: false,
        windowStart: nextWindow,
        slotIndex: count,
        targetTime,
        maxPerHour,
      };
    } catch {
      return {
        allowed: false,
        windowStart: nextWindow,
        slotIndex: 1,
        targetTime: nextWindow,
        maxPerHour,
      };
    }
  }

  /**
   * Helper to inspect current hourly usage count.
   */
  public static async getCurrentUsage(): Promise<{ currentCount: number; maxPerHour: number; windowStart: string }> {
    const maxPerHour = this.getMaxPerHour();
    const now = Date.now();
    const currentWindow = Math.floor(now / this.WINDOW_DURATION_MS) * this.WINDOW_DURATION_MS;
    const currentKey = `${this.KEY_PREFIX}${currentWindow}`;

    const countStr = await redisBullmqClient.get(currentKey);
    const currentCount = countStr ? parseInt(countStr, 10) : 0;

    return {
      currentCount,
      maxPerHour,
      windowStart: new Date(currentWindow).toISOString(),
    };
  }
}

/**
 * Detect whether an error from Nodemailer / SMTP is a rate limit or quota exceeded error.
 */
export function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const error = err as { responseCode?: number; code?: string; message?: string };
  const msg = (error.message || "").toLowerCase();
  const code = error.responseCode;
  return (
    code === 421 ||
    code === 450 ||
    code === 451 ||
    code === 454 ||
    msg.includes("rate limit") ||
    msg.includes("quota exceeded") ||
    msg.includes("too many connections") ||
    msg.includes("too many messages") ||
    msg.includes("try again later")
  );
}
