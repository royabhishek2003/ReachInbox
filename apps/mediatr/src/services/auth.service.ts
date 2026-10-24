import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import { prisma, type User } from "@mailq/db";

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
const GOOGLE_CALLBACK_URL =
  process.env.GOOGLE_CALLBACK_URL || "http://localhost:3030/api/v1/auth/google/callback";
const SESSION_SECRET = process.env.SESSION_SECRET || "mailq-session-secret-change-in-production-123456";

export interface SessionPayload {
  userId: string;
  email: string;
  iat?: number;
  exp?: number;
}

export class AuthService {
  private static oauthClient: OAuth2Client | null = null;

  public static getOAuthClient(): OAuth2Client {
    if (!this.oauthClient) {
      this.oauthClient = new OAuth2Client(
        GOOGLE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET,
        GOOGLE_CALLBACK_URL
      );
    }
    return this.oauthClient;
  }

  /**
   * Generates Google OAuth URL with state for CSRF protection.
   */
  public static getAuthUrl(state: string): string {
    const client = this.getOAuthClient();
    return client.generateAuthUrl({
      access_type: "offline",
      scope: [
        "https://www.googleapis.com/auth/userinfo.profile",
        "https://www.googleapis.com/auth/userinfo.email",
        "openid",
      ],
      state,
      prompt: "select_account",
    });
  }

  /**
   * Exchanges authorization code for tokens, verifies identity, and persists user in PostgreSQL.
   */
  public static async handleGoogleCallback(code: string): Promise<{ user: User; sessionToken: string }> {
    const client = this.getOAuthClient();
    const { tokens } = await client.getToken(code);
    client.setCredentials(tokens);

    if (!tokens.id_token) {
      throw new Error("Missing ID Token from Google");
    }

    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    if (!payload || !payload.sub || !payload.email) {
      throw new Error("Failed to verify Google user payload");
    }

    // Persist or update user in PostgreSQL using Google's stable subject ID (payload.sub)
    const user = await prisma.user.upsert({
      where: { googleId: payload.sub },
      update: {
        email: payload.email,
        name: payload.name || payload.email.split("@")[0],
        picture: payload.picture || null,
      },
      create: {
        googleId: payload.sub,
        email: payload.email,
        name: payload.name || payload.email.split("@")[0],
        picture: payload.picture || null,
      },
    });

    // Generate secure JWT session token valid for 7 days
    const sessionToken = jwt.sign(
      { userId: user.id, email: user.email } as SessionPayload,
      SESSION_SECRET,
      { expiresIn: "7d" }
    );

    return { user, sessionToken };
  }

  /**
   * Validates a session token and returns the corresponding User from the database.
   */
  public static async verifySessionToken(token: string): Promise<User | null> {
    try {
      const decoded = jwt.verify(token, SESSION_SECRET) as SessionPayload;
      if (!decoded || !decoded.userId) return null;

      const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
      });

      return user;
    } catch {
      return null;
    }
  }
}
