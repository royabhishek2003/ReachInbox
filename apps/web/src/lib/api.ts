import axios from "axios";

const API_BASE_URL = import.meta.env.VITE_MEDIATR_SERVER_LOCATION || "http://localhost:3030";

export const api = axios.create({
  baseURL: `${API_BASE_URL}/api/v1`,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("mailq_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  picture: string | null;
}

export interface EmailRecord {
  id: string;
  userId?: string | null;
  to: string;
  subject: string;
  html?: string;
  priority: string;
  status: "SCHEDULED" | "SENDING" | "SENT" | "RETRYING" | "FAILED" | "UNKNOWN";
  scheduledAt: string | null;
  attemptCount: number;
  providerMsgId: string | null;
  errorDetails: string | null;
  createdAt: string;
  sentAt: string | null;
  updatedAt: string;
}

export interface CampaignScheduleData {
  subject: string;
  html: string;
  recipients: string[];
  startAt?: string;
  delaySeconds?: number;
  hourlyLimit?: number;
  priority?: "high" | "medium" | "low";
}

export const authApi = {
  getGoogleLoginUrl(): string {
    return `${API_BASE_URL}/api/v1/auth/google`;
  },
  async getMe(): Promise<{ user: UserProfile }> {
    const res = await api.get<{ user: UserProfile }>("/auth/me");
    return res.data;
  },
  async logout(): Promise<void> {
    await api.post("/auth/logout");
  },
};

export const mailApi = {
  async scheduleCampaign(data: CampaignScheduleData) {
    const res = await api.post<{
      message: string;
      scheduledCount: number;
      emails: Array<{ id: string; to: string; scheduledAt: string | null }>;
    }>("/mail/schedule", data);
    return res.data;
  },

  async getScheduled(page = 1, q = "", limit = 50) {
    const res = await api.get<{
      emails: EmailRecord[];
      total: number;
      page: number;
      limit: number;
    }>(`/mail/scheduled?page=${page}&limit=${limit}&q=${encodeURIComponent(q)}`);
    return res.data;
  },

  async getSent(page = 1, q = "", limit = 50) {
    const res = await api.get<{
      emails: EmailRecord[];
      total: number;
      page: number;
      limit: number;
    }>(`/mail/sent?page=${page}&limit=${limit}&q=${encodeURIComponent(q)}`);
    return res.data;
  },

  async getStats() {
    const res = await api.get<{ scheduledCount: number; sentCount: number }>("/mail/stats");
    return res.data;
  },

  async cancelScheduled(id: string) {
    const res = await api.delete<{ message: string }>(`/mail/${id}`);
    return res.data;
  },

  async getStatus(id: string) {
    const res = await api.get<EmailRecord>(`/mail/status/${id}`);
    return res.data;
  },
};

export const BULLMQ_DASHBOARD_URL = `${API_BASE_URL}/admin/queues`;

export const settingsApi = {
  async getSlack() {
    const res = await api.get<{ isConnected: boolean; webhookUrl: string | null }>("/settings/slack");
    return res.data;
  },

  async connectSlack(webhookUrl: string) {
    const res = await api.post<{ message: string; isConnected: boolean }>("/settings/slack", { webhookUrl });
    return res.data;
  },

  async disconnectSlack() {
    const res = await api.delete<{ message: string; isConnected: boolean }>("/settings/slack");
    return res.data;
  },

  async testSlack() {
    const res = await api.post<{ message: string }>("/settings/slack/test");
    return res.data;
  },
};

