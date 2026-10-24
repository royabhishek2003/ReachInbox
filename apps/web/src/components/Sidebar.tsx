import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { Clock, Send, Plus, ChevronDown, LogOut, Mail, Bell, ExternalLink, Activity } from "lucide-react";
import { BULLMQ_DASHBOARD_URL } from "../lib/api";

interface SidebarProps {
  activeTab: "scheduled" | "sent";
  onTabChange: (tab: "scheduled" | "sent") => void;
  onOpenCompose: () => void;
  onOpenSlackSettings: () => void;
  scheduledCount: number;
  sentCount: number;
}

export function Sidebar({
  activeTab,
  onTabChange,
  onOpenCompose,
  onOpenSlackSettings,
  scheduledCount,
  sentCount,
}: SidebarProps) {
  const { user, logout } = useAuth();
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);

  const displayName = user?.name || "User";
  const displayEmail = user?.email || "";
  const initial = displayName.charAt(0).toUpperCase();

  return (
    <aside className="w-64 bg-white border-r border-gray-200/80 flex flex-col h-screen select-none shrink-0">
      {/* Brand Header */}
      <div className="p-6 pb-4 flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <div className="w-3.5 h-3.5 rounded-full bg-emerald-500" />
          <div className="w-3.5 h-3.5 rounded-full bg-orange-400" />
          <div className="w-3.5 h-3.5 rounded-full bg-indigo-600" />
        </div>
        <span className="font-bold text-gray-900 text-lg tracking-tight">MailQ</span>
      </div>

      {/* User Profile Pill / Dropdown */}
      <div className="px-4 mb-5 relative">
        <button
          onClick={() => setUserDropdownOpen(!userDropdownOpen)}
          className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-gray-50 border border-transparent hover:border-gray-200/60 transition-colors cursor-pointer text-left"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {user?.picture ? (
              <img
                src={user.picture}
                alt={displayName}
                className="w-8 h-8 rounded-full object-cover border border-gray-200 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 font-semibold text-xs flex items-center justify-center border border-emerald-200 shrink-0">
                {initial}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold text-gray-900 truncate">{displayName}</div>
              <div className="text-[11px] text-gray-400 truncate">{displayEmail}</div>
            </div>
          </div>
          <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
        </button>

        {userDropdownOpen && (
          <div className="absolute left-4 right-4 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg py-1.5 z-50 animate-in fade-in-50 zoom-in-95">
            <div className="px-3.5 py-2 border-b border-gray-100 text-xs">
              <div className="font-semibold text-gray-800">{displayName}</div>
              <div className="text-gray-400 truncate">{displayEmail}</div>
            </div>
            <button
              onClick={() => {
                setUserDropdownOpen(false);
                logout();
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log out</span>
            </button>
          </div>
        )}
      </div>

      {/* Primary Compose Button */}
      <div className="px-4 mb-6">
        <button
          onClick={onOpenCompose}
          className="w-full h-11 rounded-full border border-emerald-500/80 bg-emerald-50/40 hover:bg-emerald-100/60 text-emerald-700 font-medium text-sm flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer shadow-xs"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Compose</span>
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 space-y-1">
        <button
          onClick={() => onTabChange("scheduled")}
          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
            activeTab === "scheduled"
              ? "bg-emerald-50/80 text-emerald-800 font-semibold"
              : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
          }`}
        >
          <div className="flex items-center gap-3">
            <Clock className={`w-4 h-4 ${activeTab === "scheduled" ? "text-emerald-600" : "text-gray-400"}`} />
            <span>Scheduled</span>
          </div>
          {scheduledCount > 0 && (
            <span
              className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                activeTab === "scheduled"
                  ? "bg-emerald-200/60 text-emerald-900"
                  : "bg-gray-100 text-gray-500"
              }`}
            >
              {scheduledCount}
            </span>
          )}
        </button>

        <button
          onClick={() => onTabChange("sent")}
          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
            activeTab === "sent"
              ? "bg-emerald-50/80 text-emerald-800 font-semibold"
              : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
          }`}
        >
          <div className="flex items-center gap-3">
            <Send className={`w-4 h-4 ${activeTab === "sent" ? "text-emerald-600" : "text-gray-400"}`} />
            <span>Sent</span>
          </div>
          {sentCount > 0 && (
            <span
              className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                activeTab === "sent"
                  ? "bg-emerald-200/60 text-emerald-900"
                  : "bg-gray-100 text-gray-500"
              }`}
            >
              {sentCount}
            </span>
          )}
        </button>

        <div className="pt-4 pb-1 px-3">
          <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
            Integrations & Monitoring
          </span>
        </div>

        <button
          onClick={onOpenSlackSettings}
          className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <Bell className="w-4 h-4 text-emerald-600" />
            <span>Slack Alerts</span>
          </div>
          <span className="w-2 h-2 rounded-full bg-emerald-500" />
        </button>

        <a
          href={BULLMQ_DASHBOARD_URL}
          target="_blank"
          rel="noreferrer"
          className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition-colors cursor-pointer group"
        >
          <div className="flex items-center gap-3">
            <Activity className="w-4 h-4 text-indigo-600" />
            <span>Queue Dashboard</span>
          </div>
          <ExternalLink className="w-3.5 h-3.5 text-gray-400 group-hover:text-gray-600" />
        </a>
      </nav>

      {/* Footer Info */}
      <div className="p-4 border-t border-gray-100 text-[11px] text-gray-400 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Mail className="w-3.5 h-3.5 text-gray-400" />
          <span>BullMQ Active</span>
        </div>
        <span className="text-[10px] font-mono text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded">
          v1.0
        </span>
      </div>
    </aside>
  );
}
