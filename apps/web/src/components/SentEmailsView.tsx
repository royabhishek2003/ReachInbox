import type { EmailRecord } from "../lib/api";
import { Send, Search, RefreshCw, CheckCircle2, AlertCircle, Calendar } from "lucide-react";

interface SentEmailsViewProps {
  emails: EmailRecord[];
  isLoading: boolean;
  onRefresh: () => void;
  onSelectEmail: (email: EmailRecord) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
}

export function SentEmailsView({
  emails,
  isLoading,
  onRefresh,
  onSelectEmail,
  searchQuery,
  onSearchChange,
}: SentEmailsViewProps) {
  const formatTime = (dateStr: string | null) => {
    if (!dateStr) return "—";
    const d = new Date(dateStr);
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();

    const timeStr = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

    if (isToday) return `Today, ${timeStr}`;
    return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${timeStr}`;
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#f8fafc] overflow-hidden">
      {/* Top Header Bar */}
      <div className="px-8 py-5 bg-white border-b border-gray-200/80 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight">Sent Emails</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            History of successfully dispatched and failed emails
          </p>
        </div>

        <div className="flex items-center gap-3">
          {/* Search bar */}
          <div className="relative w-72">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search sent emails..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-gray-50/70 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors"
            />
          </div>

          <button
            onClick={onRefresh}
            title="Refresh"
            className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-600 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Main Content / Table */}
      <div className="flex-1 overflow-y-auto px-8 py-6">
        {isLoading && emails.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-gray-400">
            <RefreshCw className="w-6 h-6 animate-spin mb-2 text-emerald-500" />
            <span className="text-xs font-medium">Loading sent emails...</span>
          </div>
        ) : emails.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200/80 p-12 text-center max-w-md mx-auto my-12 shadow-xs">
            <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-3">
              <Send className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-gray-900">No sent emails yet</h3>
            <p className="text-xs text-gray-500 mt-1 max-w-xs mx-auto">
              Emails that have been successfully processed and sent will appear here.
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-gray-200/80 shadow-xs overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/50 text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                  <th className="py-3 px-5">Recipient</th>
                  <th className="py-3 px-5">Subject</th>
                  <th className="py-3 px-5">Priority</th>
                  <th className="py-3 px-5">Sent At</th>
                  <th className="py-3 px-5">Status</th>
                  <th className="py-3 px-5 text-right">Attempts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-xs">
                {emails.map((email) => {
                  const isSent = email.status === "SENT";
                  return (
                    <tr
                      key={email.id}
                      onClick={() => onSelectEmail(email)}
                      className="hover:bg-emerald-50/30 transition-colors cursor-pointer group"
                    >
                      <td className="py-3.5 px-5">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-800 border border-gray-200/60 max-w-[200px] truncate">
                          {email.to}
                        </span>
                      </td>

                      <td className="py-3.5 px-5 max-w-xs">
                        <div className="font-medium text-gray-900 truncate">
                          {email.subject || "(No subject)"}
                        </div>
                      </td>

                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            email.priority === "high"
                              ? "bg-red-50 text-red-700 border border-red-200"
                              : email.priority === "medium"
                              ? "bg-amber-50 text-amber-700 border border-amber-200"
                              : "bg-blue-50 text-blue-700 border border-blue-200"
                          }`}
                        >
                          {email.priority}
                        </span>
                      </td>

                      <td className="py-3.5 px-5 text-gray-600 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-gray-400" />
                          <span>{formatTime(email.sentAt || email.createdAt)}</span>
                        </div>
                      </td>

                      <td className="py-3.5 px-5">
                        {isSent ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            Sent
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-red-50 text-red-700 border border-red-200">
                            <AlertCircle className="w-3 h-3 text-red-600" />
                            {email.status}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-5 text-right font-medium text-gray-500">
                        {email.attemptCount}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
