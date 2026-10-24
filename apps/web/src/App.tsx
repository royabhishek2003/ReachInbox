import { useState, useEffect, useCallback } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { LoginScreen } from "./components/LoginScreen";
import { Sidebar } from "./components/Sidebar";
import { ScheduledEmailsView } from "./components/ScheduledEmailsView";
import { SentEmailsView } from "./components/SentEmailsView";
import { EmailDetailView } from "./components/EmailDetailView";
import { ComposeModal } from "./components/ComposeModal";
import { SlackSettingsModal } from "./components/SlackSettingsModal";
import { mailApi, type EmailRecord } from "./lib/api";
import { toast } from "sonner";

function Dashboard() {
  const { user, loading } = useAuth();

  const [activeTab, setActiveTab] = useState<"scheduled" | "sent">("scheduled");
  const [selectedEmail, setSelectedEmail] = useState<EmailRecord | null>(null);
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [isSlackSettingsOpen, setIsSlackSettingsOpen] = useState(false);

  const [scheduledEmails, setScheduledEmails] = useState<EmailRecord[]>([]);
  const [sentEmails, setSentEmails] = useState<EmailRecord[]>([]);
  const [scheduledCount, setScheduledCount] = useState(0);
  const [sentCount, setSentCount] = useState(0);

  const [searchScheduled, setSearchScheduled] = useState("");
  const [searchSent, setSearchSent] = useState("");
  const [loadingScheduled, setLoadingScheduled] = useState(false);
  const [loadingSent, setLoadingSent] = useState(false);

  // Fetch stats (counts for sidebar badges)
  const fetchStats = useCallback(async () => {
    try {
      const data = await mailApi.getStats();
      setScheduledCount(data.scheduledCount);
      setSentCount(data.sentCount);
    } catch (err) {
      console.error("Failed to fetch stats", err);
    }
  }, []);

  // Fetch scheduled emails
  const fetchScheduled = useCallback(async (q = "") => {
    try {
      setLoadingScheduled(true);
      const data = await mailApi.getScheduled(1, q, 100);
      setScheduledEmails(data.emails);
    } catch (err) {
      console.error("Failed to fetch scheduled emails", err);
    } finally {
      setLoadingScheduled(false);
    }
  }, []);

  // Fetch sent emails
  const fetchSent = useCallback(async (q = "") => {
    try {
      setLoadingSent(true);
      const data = await mailApi.getSent(1, q, 100);
      setSentEmails(data.emails);
    } catch (err) {
      console.error("Failed to fetch sent emails", err);
    } finally {
      setLoadingSent(false);
    }
  }, []);

  // Initial load and periodic refresh
  useEffect(() => {
    if (user) {
      fetchStats();
      fetchScheduled(searchScheduled);
      fetchSent(searchSent);

      // Auto refresh stats and lists every 15s to capture queued/sent updates
      const interval = setInterval(() => {
        fetchStats();
        if (activeTab === "scheduled") {
          fetchScheduled(searchScheduled);
        } else {
          fetchSent(searchSent);
        }
      }, 15000);

      return () => clearInterval(interval);
    }
  }, [user, activeTab, fetchStats, fetchScheduled, fetchSent, searchScheduled, searchSent]);

  const handleTabChange = (tab: "scheduled" | "sent") => {
    setActiveTab(tab);
    setSelectedEmail(null);
  };

  const handleComposeSuccess = () => {
    toast.success("Campaign scheduled successfully!", {
      description: "Emails have been added to the queue with rate limits applied.",
    });
    fetchStats();
    fetchScheduled();
    setActiveTab("scheduled");
  };

  if (loading) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-[#f8fafc]">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-3.5 h-3.5 rounded-full bg-emerald-500 animate-bounce" />
          <div className="w-3.5 h-3.5 rounded-full bg-orange-400 animate-bounce [animation-delay:0.15s]" />
          <div className="w-3.5 h-3.5 rounded-full bg-indigo-600 animate-bounce [animation-delay:0.3s]" />
        </div>
        <span className="text-xs font-semibold text-gray-500">Loading MailQ...</span>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#f8fafc] font-sans antialiased text-gray-900">
      {/* Left Sidebar matching Figma */}
      <Sidebar
        activeTab={activeTab}
        onTabChange={handleTabChange}
        onOpenCompose={() => setIsComposeOpen(true)}
        onOpenSlackSettings={() => setIsSlackSettingsOpen(true)}
        scheduledCount={scheduledCount}
        sentCount={sentCount}
      />

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col h-full overflow-hidden">
        {selectedEmail ? (
          <EmailDetailView
            email={selectedEmail}
            onBack={() => setSelectedEmail(null)}
            onRefresh={() => {
              fetchStats();
              if (activeTab === "scheduled") fetchScheduled(searchScheduled);
              else fetchSent(searchSent);
            }}
          />
        ) : activeTab === "scheduled" ? (
          <ScheduledEmailsView
            emails={scheduledEmails}
            isLoading={loadingScheduled}
            onRefresh={() => {
              fetchStats();
              fetchScheduled(searchScheduled);
            }}
            onSelectEmail={(email) => setSelectedEmail(email)}
            searchQuery={searchScheduled}
            onSearchChange={(q) => {
              setSearchScheduled(q);
              fetchScheduled(q);
            }}
          />
        ) : (
          <SentEmailsView
            emails={sentEmails}
            isLoading={loadingSent}
            onRefresh={() => {
              fetchStats();
              fetchSent(searchSent);
            }}
            onSelectEmail={(email) => setSelectedEmail(email)}
            searchQuery={searchSent}
            onSearchChange={(q) => {
              setSearchSent(q);
              fetchSent(q);
            }}
          />
        )}
      </main>

      {/* Compose Campaign Modal matching Figma */}
      <ComposeModal
        isOpen={isComposeOpen}
        onClose={() => setIsComposeOpen(false)}
        onSuccess={handleComposeSuccess}
      />

      {/* Slack Live Alerts Modal */}
      <SlackSettingsModal
        isOpen={isSlackSettingsOpen}
        onClose={() => setIsSlackSettingsOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Dashboard />
    </AuthProvider>
  );
}
