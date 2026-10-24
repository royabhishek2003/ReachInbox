import { useState } from "react";
import { mailApi, type EmailRecord } from "../lib/api";
import { Clock, Trash2, Calendar, Search, RefreshCw } from "lucide-react";

interface ScheduledEmailsViewProps {
  emails: EmailRecord[];
  isLoading: boolean;
  onRefresh: () => void;
  onSelectEmail: (email: EmailRecord) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
}

export function ScheduledEmailsView({
  emails,
  isLoading,
  onRefresh,
  onSelectEmail,
  searchQuery,
  onSearchChange,
}: ScheduledEmailsViewProps) {
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const handleCancel = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!window.confirm("Are you sure you want to cancel this scheduled email?")) return;
    try {
      setCancellingId(id);
      await mailApi.cancelScheduled(id);
      onRefresh();
    } catch (err) {
      console.error("Failed to cancel email", err);
      alert("Failed to cancel scheduled email. Please try again.");
    } finally {
      setCancellingId(null);
    }
  };

  const formatScheduledTime = (dateStr: string | null) => {
    if (!dateStr) return "Pending";
    const d = new Date(dateStr);
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const isTomorrow = d.toDateString() === tomorrow.toDateString();

    const timeStr = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

    if (isToday) return `Today, ${timeStr}`;
    if (isTomorrow) return `Tomorrow, ${timeStr}`;
    return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${timeStr}`;
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#f8fafc] overflow-hidden">
      {/* Top Header Bar */}
      <div className="px-8 py-5 bg-white border-b border-gray-200/80 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight">Scheduled Emails</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Emails queued for delivery respecting hourly limits and spacing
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
              placeholder="Search scheduled..."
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
            <span className="text-xs font-medium">Loading scheduled emails...</span>
          </div>
        ) : emails.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200/80 p-12 text-center max-w-md mx-auto my-12 shadow-xs">
            <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-3">
              <Calendar className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-gray-900">No scheduled emails</h3>
            <p className="text-xs text-gray-500 mt-1 max-w-xs mx-auto">
              Compose a new email and use "Send Later" to queue it with hourly rate limiting and automated delays.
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
                  <th className="py-3 px-5">Scheduled For</th>
                  <th className="py-3 px-5">Status</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-xs">
                {emails.map((email) => {
                  const isCancelling = cancellingId === email.id;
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
                          <Clock className="w-3.5 h-3.5 text-gray-400" />
                          <span>{formatScheduledTime(email.scheduledAt)}</span>
                        </div>
                      </td>

                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                            email.status === "SCHEDULED"
                              ? "bg-amber-50 text-amber-700 border border-amber-200"
                              : email.status === "SENDING"
                              ? "bg-blue-50 text-blue-700 border border-blue-200 animate-pulse"
                              : email.status === "RETRYING"
                              ? "bg-purple-50 text-purple-700 border border-purple-200"
                              : "bg-gray-100 text-gray-700"
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-current" />
                          {email.status}
                        </span>
                      </td>

                      <td className="py-3.5 px-5 text-right">
                        <button
                          onClick={(e) => handleCancel(e, email.id)}
                          disabled={isCancelling}
                          title="Cancel scheduled email"
                          className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors opacity-70 group-hover:opacity-100 cursor-pointer disabled:opacity-30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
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
