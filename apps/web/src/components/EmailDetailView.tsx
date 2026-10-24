import { useState } from "react";
import { mailApi, type EmailRecord } from "../lib/api";
import { ArrowLeft, Clock, CheckCircle2, AlertCircle, Star, Trash2, ExternalLink } from "lucide-react";

interface EmailDetailViewProps {
  email: EmailRecord;
  onBack: () => void;
  onRefresh: () => void;
}

export function EmailDetailView({ email, onBack, onRefresh }: EmailDetailViewProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [isStarred, setIsStarred] = useState(false);

  const handleDelete = async () => {
    if (!window.confirm("Are you sure you want to delete/cancel this email?")) return;
    try {
      setIsDeleting(true);
      await mailApi.cancelScheduled(email.id);
      onBack();
      onRefresh();
    } catch (err) {
      console.error(err);
      alert("Failed to delete email");
    } finally {
      setIsDeleting(false);
    }
  };

  const recipientInitial = email.to.charAt(0).toUpperCase();

  const isSent = email.status === "SENT";
  const isFailed = email.status === "FAILED";
  const isScheduled = email.status === "SCHEDULED";

  const etherealUrlMatch = email.errorDetails?.match(/https:\/\/ethereal\.email\/message\/[a-zA-Z0-9.-]+/);
  const etherealUrl = etherealUrlMatch ? etherealUrlMatch[0] : null;

  return (
    <div className="flex-1 flex flex-col h-full bg-[#f8fafc] overflow-hidden">
      {/* Top Header Bar */}
      <div className="px-8 py-5 bg-white border-b border-gray-200/80 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <button
            onClick={onBack}
            className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-600 transition-colors cursor-pointer"
            title="Back to list"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="min-w-0">
            <h1 className="text-lg font-bold text-gray-900 tracking-tight truncate flex items-center gap-2">
              <span>{email.subject || "(No subject)"}</span>
              <span className="text-xs font-normal text-gray-400">|</span>
              <span className="text-xs font-mono font-normal text-gray-400 truncate">{email.id}</span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsStarred(!isStarred)}
            title="Star email"
            className={`p-2 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors cursor-pointer ${
              isStarred ? "text-amber-500 fill-amber-500" : "text-gray-400"
            }`}
          >
            <Star className={`w-4 h-4 ${isStarred ? "fill-current" : ""}`} />
          </button>

          {isScheduled && (
            <button
              onClick={handleDelete}
              disabled={isDeleting}
              title="Cancel scheduled email"
              className="p-2 rounded-lg border border-gray-200 hover:bg-red-50 text-gray-400 hover:text-red-600 transition-colors cursor-pointer disabled:opacity-40"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Container */}
      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="max-w-4xl mx-auto space-y-5">
          {/* Email Info Header Card */}
          <div className="bg-white rounded-2xl border border-gray-200/80 p-6 shadow-xs">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-800 font-bold text-sm flex items-center justify-center border border-emerald-200">
                  {recipientInitial}
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-gray-900 text-sm">{email.to}</span>
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        email.priority === "high"
                          ? "bg-red-50 text-red-700 border border-red-200"
                          : email.priority === "medium"
                          ? "bg-amber-50 text-amber-700 border border-amber-200"
                          : "bg-blue-50 text-blue-700 border border-blue-200"
                      }`}
                    >
                      {email.priority} priority
                    </span>
                  </div>

                  <div className="text-xs text-gray-500 mt-0.5">
                    To: <span className="text-gray-700 font-medium">{email.to}</span>
                  </div>
                </div>
              </div>

              {/* Status Badge */}
              <div>
                {isSent ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Sent
                  </span>
                ) : isFailed ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
                    <AlertCircle className="w-3.5 h-3.5 text-red-600" />
                    Failed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    Scheduled
                  </span>
                )}
              </div>
            </div>

            {/* Timestamps Row */}
            <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap gap-6 text-xs text-gray-500">
              <div>
                <span className="font-medium text-gray-700">Created:</span>{" "}
                {new Date(email.createdAt).toLocaleString()}
              </div>

              {email.scheduledAt && (
                <div>
                  <span className="font-medium text-gray-700">Scheduled for:</span>{" "}
                  {new Date(email.scheduledAt).toLocaleString()}
                </div>
              )}

              {email.sentAt && (
                <div>
                  <span className="font-medium text-gray-700">Sent at:</span>{" "}
                  {new Date(email.sentAt).toLocaleString()}
                </div>
              )}

              <div>
                <span className="font-medium text-gray-700">Attempts:</span> {email.attemptCount}
              </div>
            </div>
          </div>

          {/* Error / Provider Details Alert (if any) */}
          {email.errorDetails && (
            <div className={`p-4 rounded-xl border text-xs ${
              isFailed ? "bg-red-50/60 border-red-200 text-red-800" : "bg-gray-50 border-gray-200 text-gray-700"
            }`}>
              <div className="font-semibold mb-1 flex items-center gap-1.5">
                {isFailed && <AlertCircle className="w-4 h-4 text-red-600" />}
                Delivery Information:
              </div>
              <div className="font-mono text-[11px] whitespace-pre-wrap">{email.errorDetails}</div>

              {etherealUrl && (
                <div className="mt-3 pt-2 border-t border-gray-200">
                  <a
                    href={etherealUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-600 hover:text-emerald-700 font-semibold text-xs"
                  >
                    <span>View sent email in Ethereal inbox</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Message Body Card */}
          <div className="bg-white rounded-2xl border border-gray-200/80 p-8 shadow-xs">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-4">
              Email Content
            </h3>
            {email.html ? (
              <div
                className="prose prose-sm max-w-none text-gray-800 text-sm leading-relaxed"
                dangerouslySetInnerHTML={{ __html: email.html }}
              />
            ) : (
              <div className="text-gray-400 italic text-sm">No body content</div>
            )}
          </div>

          {/* Provider Metadata Card */}
          {email.providerMsgId && (
            <div className="bg-white rounded-2xl border border-gray-200/80 p-5 shadow-xs text-xs text-gray-600 flex items-center justify-between">
              <div>
                <span className="font-semibold text-gray-800">SMTP Provider Message ID:</span>{" "}
                <span className="font-mono text-[11px] text-gray-500">{email.providerMsgId}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
