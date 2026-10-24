import { useState, useEffect } from "react";
import { settingsApi } from "../lib/api";
import { X, Bell, CheckCircle2, AlertCircle, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";

interface SlackSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SlackSettingsModal({ isOpen, onClose }: SlackSettingsModalProps) {
  const [webhookUrl, setWebhookUrl] = useState("");
  const [isConnected, setIsConnected] = useState(false);
  const [maskedUrl, setMaskedUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isTesting, setIsTesting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      loadStatus();
    }
  }, [isOpen]);

  const loadStatus = async () => {
    try {
      setIsLoading(true);
      const data = await settingsApi.getSlack();
      setIsConnected(data.isConnected);
      setMaskedUrl(data.webhookUrl);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!webhookUrl.trim() || !webhookUrl.startsWith("http")) {
      toast.error("Please provide a valid Slack webhook URL");
      return;
    }

    try {
      setIsLoading(true);
      await settingsApi.connectSlack(webhookUrl.trim());
      toast.success("Slack webhook connected successfully!");
      setWebhookUrl("");
      loadStatus();
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to connect Slack");
    } finally {
      setIsLoading(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      setIsLoading(true);
      await settingsApi.disconnectSlack();
      toast.info("Slack disconnected. Rate limit alerts will safely skip.");
      loadStatus();
    } catch (err: any) {
      toast.error("Failed to disconnect Slack");
    } finally {
      setIsLoading(false);
    }
  };

  const handleTest = async () => {
    try {
      setIsTesting(true);
      const res = await settingsApi.testSlack();
      toast.success(res.message);
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Test alert failed. Check webhook URL.");
    } finally {
      setIsTesting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-xs animate-in fade-in-50">
      <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-gray-200/80 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-gray-900">Slack Alerts Integration</h3>
              <p className="text-[11px] text-gray-400">Real-time alerts when hourly email limit is reached</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          {/* Status Box */}
          <div className={`p-4 rounded-xl border flex items-center justify-between text-xs ${
            isConnected
              ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
              : "bg-gray-50 border-gray-200 text-gray-700"
          }`}>
            <div className="flex items-center gap-2.5">
              {isConnected ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-gray-400 shrink-0" />
              )}
              <div>
                <div className="font-semibold">
                  {isConnected ? "Slack Connected & Active" : "Slack Not Connected"}
                </div>
                <div className="text-[11px] text-gray-500 font-mono mt-0.5">
                  {isConnected ? maskedUrl : "Rate limit hits will safely skip alerts (no crash)"}
                </div>
              </div>
            </div>

            {isConnected && (
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={isLoading}
                title="Disconnect Slack"
                className="p-1.5 rounded-lg text-red-500 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Test Button if connected */}
          {isConnected && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleTest}
                disabled={isTesting}
                className="px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-xs font-medium text-gray-700 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 text-emerald-600" />
                <span>{isTesting ? "Sending test..." : "Send Test Notification"}</span>
              </button>
            </div>
          )}

          {/* Form to connect or update */}
          <form onSubmit={handleConnect} className="space-y-3 pt-2 border-t border-gray-100">
            <label className="block text-xs font-medium text-gray-700">
              {isConnected ? "Update Webhook URL" : "Connect Incoming Webhook URL"}
            </label>
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://hooks.slack.com/services/T.../B.../..."
              className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 font-mono"
            />
            <p className="text-[11px] text-gray-400">
              Connect or reconnect at runtime without restarting the server or redeploying.
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-xl transition-colors cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={isLoading || !webhookUrl.trim()}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-xl transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
              >
                {isLoading ? "Saving..." : isConnected ? "Update Webhook" : "Connect Slack"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
