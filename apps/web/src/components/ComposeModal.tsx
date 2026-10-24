import { useState, useRef } from "react";
import { useAuth } from "../context/AuthContext";
import { mailApi } from "../lib/api";
import { parseRecipientFile } from "../lib/csvParser";
import {
  X,
  Upload,
  Clock,
  Send,
  Trash2,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  AlignLeft,
  AlignCenter,
  AlignRight,
} from "lucide-react";

interface ComposeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function ComposeModal({ isOpen, onClose, onSuccess }: ComposeModalProps) {
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);

  const [toInput, setToInput] = useState("");
  const [recipients, setRecipients] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [delaySeconds, setDelaySeconds] = useState<number>(2);
  const [hourlyLimit, setHourlyLimit] = useState<number>(100);
  const [priority, setPriority] = useState<"high" | "medium" | "low">("medium");

  // Send Later Popover state
  const [sendLaterOpen, setSendLaterOpen] = useState(false);
  const [scheduledTime, setScheduledTime] = useState<string>(""); // ISO string or empty for immediate
  const [customDateTime, setCustomDateTime] = useState<string>("");

  // Upload feedback state
  const [uploadFeedback, setUploadFeedback] = useState<{
    added: number;
    duplicates: number;
    invalid: number;
  } | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  // Add recipient from toInput
  const handleAddRecipient = (value: string) => {
    const trimmed = value.trim().replace(/,/g, "");
    if (!trimmed) return;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (emailRegex.test(trimmed)) {
      if (!recipients.includes(trimmed)) {
        setRecipients([...recipients, trimmed]);
      }
      setToInput("");
    }
  };

  const handleToKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || e.key === "Tab") {
      e.preventDefault();
      handleAddRecipient(toInput);
    } else if (e.key === "Backspace" && !toInput && recipients.length > 0) {
      setRecipients(recipients.slice(0, -1));
    }
  };

  const handleRemoveRecipient = (email: string) => {
    setRecipients(recipients.filter((r) => r !== email));
  };

  // CSV/TXT File Upload
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const result = await parseRecipientFile(file);
      const existingSet = new Set(recipients);
      const newEmails: string[] = [];
      let duplicateCount = result.duplicateCount;

      for (const email of result.validEmails) {
        if (existingSet.has(email)) {
          duplicateCount++;
        } else {
          newEmails.push(email);
        }
      }

      setRecipients([...recipients, ...newEmails]);
      setUploadFeedback({
        added: newEmails.length,
        duplicates: duplicateCount,
        invalid: result.invalidCount,
      });

      setTimeout(() => {
        setUploadFeedback(null);
      }, 5000);
    } catch (err: any) {
      setErrorMessage(err.message || "Failed to parse recipient file");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Editor formatting commands
  const executeCommand = (command: string, value: string | undefined = undefined) => {
    document.execCommand(command, false, value);
    if (editorRef.current) {
      editorRef.current.focus();
    }
  };

  // Quick preset dates
  const setPresetTomorrowMorning = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    setScheduledTime(d.toISOString());
    setSendLaterOpen(false);
  };

  const setPresetTomorrowAfternoon = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(13, 0, 0, 0);
    setScheduledTime(d.toISOString());
    setSendLaterOpen(false);
  };

  const setPresetMondayMorning = () => {
    const d = new Date();
    const day = d.getDay();
    const diff = d.getDate() + (day === 0 ? 1 : 8 - day);
    d.setDate(diff);
    d.setHours(9, 0, 0, 0);
    setScheduledTime(d.toISOString());
    setSendLaterOpen(false);
  };

  const handleCustomDateTimeChange = (val: string) => {
    setCustomDateTime(val);
    if (val) {
      setScheduledTime(new Date(val).toISOString());
    }
  };

  // Submit
  const handleSubmit = async () => {
    setErrorMessage(null);
    let allRecipients = [...recipients];
    if (toInput.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      const trimmed = toInput.trim().replace(/,/g, "");
      if (emailRegex.test(trimmed) && !allRecipients.includes(trimmed)) {
        allRecipients.push(trimmed);
      }
    }

    if (allRecipients.length === 0) {
      setErrorMessage("Please specify at least one recipient email address.");
      return;
    }

    if (!subject.trim()) {
      setErrorMessage("Please enter an email subject line.");
      return;
    }

    const htmlContent = editorRef.current ? editorRef.current.innerHTML : "";
    if (!htmlContent || htmlContent === "<br>" || !editorRef.current?.innerText.trim()) {
      setErrorMessage("Please enter email body content.");
      return;
    }

    try {
      setIsSubmitting(true);
      await mailApi.scheduleCampaign({
        subject: subject.trim(),
        html: htmlContent,
        recipients: allRecipients,
        startAt: scheduledTime || undefined,
        delaySeconds,
        hourlyLimit,
        priority,
      });

      onSuccess();
      onClose();
    } catch (err: any) {
      console.error("Failed to schedule campaign", err);
      setErrorMessage(
        err.response?.data?.message || err.message || "Failed to schedule email campaign."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-xs animate-in fade-in-50">
      <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-gray-200/80 flex flex-col max-h-[90vh] overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-white shrink-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-gray-900 text-sm">New Message</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={onClose}
              className="p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {errorMessage && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* From Field */}
          <div className="flex items-center gap-3 text-xs">
            <span className="text-gray-400 w-16 font-medium">From:</span>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-gray-100/80 border border-gray-200 text-gray-700 font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>{user?.name || "Sender"} &lt;{user?.email}&gt;</span>
            </div>
          </div>

          {/* To Field with Recipient Chips & Upload List button */}
          <div className="space-y-1.5">
            <div className="flex items-start gap-3 text-xs">
              <span className="text-gray-400 w-16 font-medium pt-2">To:</span>
              <div className="flex-1 flex flex-wrap items-center gap-1.5 p-2 min-h-[42px] rounded-xl border border-gray-200 bg-white focus-within:ring-2 focus-within:ring-emerald-500/20 focus-within:border-emerald-500">
                {recipients.map((email) => (
                  <span
                    key={email}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/80 animate-in fade-in-50"
                  >
                    <span>{email}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveRecipient(email)}
                      className="hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}

                <input
                  type="email"
                  value={toInput}
                  onChange={(e) => setToInput(e.target.value)}
                  onKeyDown={handleToKeyDown}
                  onBlur={() => handleAddRecipient(toInput)}
                  placeholder={recipients.length === 0 ? "recipient@example.com (comma/enter separated)" : "Add more..."}
                  className="flex-1 min-w-[140px] text-xs outline-none bg-transparent py-1 px-1 text-gray-800 placeholder-gray-400"
                />

                {/* Upload List Button */}
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept=".csv,.txt"
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-medium transition-colors cursor-pointer shrink-0 border border-gray-200/70"
                >
                  <Upload className="w-3 h-3" />
                  <span>Upload List</span>
                </button>
              </div>
            </div>

            {/* Recipient summary / feedback */}
            {recipients.length > 0 && (
              <div className="flex items-center justify-between pl-20 text-[11px] text-gray-500">
                <span>{recipients.length} {recipients.length === 1 ? "recipient" : "recipients"} added</span>
                <button
                  type="button"
                  onClick={() => setRecipients([])}
                  className="text-red-500 hover:underline cursor-pointer"
                >
                  Clear all
                </button>
              </div>
            )}

            {uploadFeedback && (
              <div className="ml-20 p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-[11px] text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>
                  Imported <strong>{uploadFeedback.added}</strong> recipients
                  {uploadFeedback.duplicates > 0 && ` (${uploadFeedback.duplicates} duplicates ignored)`}
                  {uploadFeedback.invalid > 0 && ` (${uploadFeedback.invalid} invalid ignored)`}
                </span>
              </div>
            )}
          </div>

          {/* Subject Field */}
          <div className="flex items-center gap-3 text-xs">
            <span className="text-gray-400 w-16 font-medium">Subject:</span>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Campaign subject line..."
              className="flex-1 px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
          </div>

          {/* Rate Limiting & Pacing Controls (from Figma Frame 5) */}
          <div className="p-3.5 bg-gray-50/80 rounded-xl border border-gray-200/70 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-gray-700">
              <span>Delivery Pacing & Limits</span>
              <span className="text-[10px] text-gray-400 font-normal">FIFO window rollover active</span>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">
                  Delay between emails
                </label>
                <div className="flex items-center">
                  <input
                    type="number"
                    min="0"
                    max="3600"
                    value={delaySeconds}
                    onChange={(e) => setDelaySeconds(Math.max(0, parseInt(e.target.value) || 0))}
                    className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-xs focus:outline-none focus:border-emerald-500"
                  />
                  <span className="ml-1.5 text-gray-400 text-[11px]">sec</span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">
                  Hourly limit
                </label>
                <div className="flex items-center">
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={hourlyLimit}
                    onChange={(e) => setHourlyLimit(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-xs focus:outline-none focus:border-emerald-500"
                  />
                  <span className="ml-1.5 text-gray-400 text-[11px]">/hr</span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">
                  Queue Priority
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-xs focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="high">High Priority</option>
                  <option value="medium">Medium Priority</option>
                  <option value="low">Low Priority</option>
                </select>
              </div>
            </div>
          </div>

          {/* Rich Text Editor Toolbar */}
          <div className="border border-gray-200 rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-emerald-500/20 focus-within:border-emerald-500">
            <div className="px-3 py-2 bg-gray-50/70 border-b border-gray-200/80 flex items-center gap-1 flex-wrap">
              <button
                type="button"
                onClick={() => executeCommand("bold")}
                title="Bold"
                className="p-1.5 rounded hover:bg-gray-200 text-gray-600 transition-colors cursor-pointer"
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => executeCommand("italic")}
                title="Italic"
                className="p-1.5 rounded hover:bg-gray-200 text-gray-600 transition-colors cursor-pointer"
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => executeCommand("underline")}
                title="Underline"
                className="p-1.5 rounded hover:bg-gray-200 text-gray-600 transition-colors cursor-pointer"
              >
                <Underline className="w-3.5 h-3.5" />
              </button>

              <div className="w-[1px] h-4 bg-gray-200 mx-1" />

              <button
                type="button"
                onClick={() => executeCommand("insertUnorderedList")}
                title="Bullet List"
                className="p-1.5 rounded hover:bg-gray-200 text-gray-600 transition-colors cursor-pointer"
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => executeCommand("insertOrderedList")}
                title="Numbered List"
                className="p-1.5 rounded hover:bg-gray-200 text-gray-600 transition-colors cursor-pointer"
              >
                <ListOrdered className="w-3.5 h-3.5" />
              </button>

              <div className="w-[1px] h-4 bg-gray-200 mx-1" />

              <button
                type="button"
                onClick={() => executeCommand("justifyLeft")}
                title="Align Left"
                className="p-1.5 rounded hover:bg-gray-200 text-gray-600 transition-colors cursor-pointer"
              >
                <AlignLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => executeCommand("justifyCenter")}
                title="Align Center"
                className="p-1.5 rounded hover:bg-gray-200 text-gray-600 transition-colors cursor-pointer"
              >
                <AlignCenter className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => executeCommand("justifyRight")}
                title="Align Right"
                className="p-1.5 rounded hover:bg-gray-200 text-gray-600 transition-colors cursor-pointer"
              >
                <AlignRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Editable Content Area */}
            <div
              ref={editorRef}
              contentEditable
              role="textbox"
              aria-multiline="true"
              className="p-4 min-h-[160px] text-xs text-gray-800 outline-none leading-relaxed prose prose-xs max-w-none"
              data-placeholder="Write your email body here..."
            />
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-between bg-white shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
            title="Discard"
          >
            <Trash2 className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3 relative">
            {/* Scheduled time info pill */}
            {scheduledTime && (
              <span className="text-xs text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                <span>{new Date(scheduledTime).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                <button
                  type="button"
                  onClick={() => setScheduledTime("")}
                  className="hover:text-red-600 ml-1 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {/* Send Later Popover Toggle Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setSendLaterOpen(!sendLaterOpen)}
                className="px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5 text-gray-500" />
                <span>{scheduledTime ? "Change Time" : "Send Later"}</span>
                <ChevronDown className="w-3 h-3 text-gray-400" />
              </button>

              {/* Popover */}
              {sendLaterOpen && (
                <div className="absolute right-0 bottom-full mb-2 w-72 bg-white rounded-2xl shadow-xl border border-gray-200 p-4 z-50 animate-in fade-in-50 zoom-in-95 space-y-3">
                  <div className="text-xs font-semibold text-gray-800">Schedule Delivery</div>

                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setScheduledTime("");
                        setSendLaterOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left text-xs text-gray-700 hover:bg-gray-50 rounded-lg transition-colors flex items-center justify-between"
                    >
                      <span>Send immediately</span>
                      {!scheduledTime && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                    </button>

                    <button
                      type="button"
                      onClick={setPresetTomorrowMorning}
                      className="w-full px-3 py-2 text-left text-xs text-gray-700 hover:bg-gray-50 rounded-lg transition-colors"
                    >
                      Tomorrow morning (9:00 AM)
                    </button>

                    <button
                      type="button"
                      onClick={setPresetTomorrowAfternoon}
                      className="w-full px-3 py-2 text-left text-xs text-gray-700 hover:bg-gray-50 rounded-lg transition-colors"
                    >
                      Tomorrow afternoon (1:00 PM)
                    </button>

                    <button
                      type="button"
                      onClick={setPresetMondayMorning}
                      className="w-full px-3 py-2 text-left text-xs text-gray-700 hover:bg-gray-50 rounded-lg transition-colors"
                    >
                      Monday morning (9:00 AM)
                    </button>
                  </div>

                  <div className="pt-2 border-t border-gray-100">
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">
                      Pick custom date & time
                    </label>
                    <input
                      type="datetime-local"
                      value={customDateTime}
                      onChange={(e) => handleCustomDateTimeChange(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Primary Action Button (Green CTA matching Figma) */}
            <button
              type="button"
              onClick={handleSubmit}
              disabled={isSubmitting}
              className="h-9 px-5 rounded-full bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-medium text-xs flex items-center gap-2 transition-colors cursor-pointer shadow-xs disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Scheduling...</span>
                </>
              ) : scheduledTime ? (
                <>
                  <Clock className="w-3.5 h-3.5" />
                  <span>Schedule Send</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Now</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
