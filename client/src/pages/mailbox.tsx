import { Skeleton } from "@/components/ui/skeleton";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import { apiRequest } from "@/lib/queryClient";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Bell, CheckCircle2, AlertTriangle, DollarSign,
  Megaphone, Info, RefreshCw, Inbox, CheckCheck, Activity,
} from "lucide-react";

type NotifType = "success" | "warning" | "payment" | "campaign" | "info" | "system";

interface Notification {
  id: string;
  type: NotifType;
  title: string;
  body: string;
  time: string;
  read: boolean;
}

const TYPE_STYLES: Record<NotifType, { bg: string; icon: string; Icon: React.ElementType }> = {
  success:  { bg: "bg-emerald-500/15", icon: "text-emerald-600 dark:text-emerald-400", Icon: CheckCircle2 },
  warning:  { bg: "bg-amber-500/15",   icon: "text-amber-600 dark:text-amber-400", Icon: AlertTriangle },
  payment:  { bg: "bg-green-500/15",   icon: "text-green-600 dark:text-green-400", Icon: DollarSign },
  campaign: { bg: "bg-primary/10",     icon: "text-primary", Icon: Megaphone },
  info:     { bg: "bg-blue-500/15",    icon: "text-blue-600 dark:text-blue-400", Icon: Info },
  system:   { bg: "bg-muted",          icon: "text-muted-foreground", Icon: RefreshCw },
};

function timeLabel(dateStr: string) {
  const date = new Date(dateStr);
  const diff = Date.now() - date.getTime();
  if (diff < 60 * 60 * 1000) return formatDistanceToNow(date, { addSuffix: true });
  if (diff < 24 * 60 * 60 * 1000) return format(date, "h:mm a");
  if (diff < 7 * 24 * 60 * 60 * 1000) return format(date, "EEE");
  return format(date, "d MMM");
}

// Only publisher notifications (id `pub-<n>`) have a persisted read flag we can
// clear. Creator-outreach / brand-invite items derive "read" from business
// status, so a click can't mark them read — render those as non-interactive.
function isMarkable(id: string) {
  return id.startsWith("pub-");
}

function NotifCard({
  n,
  onMarkRead,
  pending,
}: {
  n: Notification;
  onMarkRead: (id: string) => void;
  pending: boolean;
}) {
  const style = TYPE_STYLES[n.type] || TYPE_STYLES.info;
  const Icon = style.Icon;
  const clickable = !n.read && !pending && isMarkable(n.id);

  return (
    <button
      type="button"
      onClick={() => { if (clickable) onMarkRead(n.id); }}
      disabled={!clickable}
      aria-label={clickable ? `${n.title}, mark as read` : n.title}
      data-testid={`notif-${n.id}`}
      className={`w-full text-left flex gap-3 p-4 rounded-2xl transition ${
        !n.read
          ? clickable
            ? "bg-muted/30 border border-border/50 hover:bg-muted/50 cursor-pointer"
            : "bg-muted/30 border border-border/50 cursor-default"
          : "bg-transparent border border-transparent cursor-default"
      } ${pending ? "opacity-60" : ""}`}
    >
      <div className={`w-9 h-9 rounded-xl ${style.bg} flex items-center justify-center shrink-0`}>
        <Icon size={16} className={style.icon} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <p className={`text-sm leading-tight ${!n.read ? "font-semibold text-foreground" : "font-medium text-foreground/70"}`}>
            {n.title}
          </p>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] text-muted-foreground">{timeLabel(n.time)}</span>
            {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />}
          </div>
        </div>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed line-clamp-2">{n.body}</p>
      </div>
    </button>
  );
}

/** The shape of the list while it loads: rows, not an empty inbox. */
function LoadingRows() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading your activity">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-3 rounded-inner border p-3">
          <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-2/5 rounded-full" />
            <Skeleton className="h-3 w-4/5 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

function EmptyState({ label, hint }: { label: string; hint: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="w-16 h-16 rounded-full bg-muted/50 flex items-center justify-center mb-4">
        <Inbox size={24} className="text-muted-foreground" />
      </div>
      <p className="text-sm font-medium text-foreground/70">{label}</p>
      <p className="text-xs text-muted-foreground mt-1">{hint}</p>
    </div>
  );
}

export default function Mailbox() {
  const [tab, setTab] = useState<"unread" | "activity">("unread");
  const queryClient = useQueryClient();

  const { data: notifications = [], isLoading } = useQuery<Notification[]>({
    queryKey: ["/api/mailbox/notifications"],
    queryFn: async () => {
      const res = await fetch("/api/mailbox/notifications", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/mailbox/notifications"] });
    queryClient.invalidateQueries({ queryKey: ["/api/mailbox/unread-count"] });
  };

  const markRead = useMutation({
    mutationFn: (id: string) =>
      apiRequest("PATCH", `/api/mailbox/notifications/${encodeURIComponent(id)}/read`),
    onSuccess: invalidate,
  });

  const markAllRead = useMutation({
    mutationFn: () => apiRequest("POST", "/api/mailbox/read-all"),
    onSuccess: invalidate,
  });

  const unread = notifications.filter((n) => !n.read).length;
  const unreadList = notifications.filter((n) => !n.read);
  const list = tab === "unread" ? unreadList : notifications;
  // "Mark all read" only does something when there are persistable (pub-) unread
  // items; hide it otherwise so it isn't a dead control.
  const markableUnread = unreadList.filter((n) => isMarkable(n.id)).length;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-foreground">Activity</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {unread > 0 ? `${unread} unread item${unread > 1 ? "s" : ""}` : "All caught up"}
            </p>
          </div>
          {unread > 0 && (
            <Badge className="bg-primary text-primary-foreground border-0 text-xs px-2 py-0.5 rounded-full">
              {unread}
            </Badge>
          )}
        </div>
        {markableUnread > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => markAllRead.mutate()}
            disabled={markAllRead.isPending}
            className="text-xs gap-1.5 text-muted-foreground hover:text-foreground"
            data-testid="button-mark-all-read"
          >
            <CheckCheck size={14} />
            Mark all read
          </Button>
        )}
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
        <TabsList className="border border-border rounded-full p-1 mb-2 w-full h-10">
          <TabsTrigger
            value="unread"
            className="flex-1 rounded-full text-xs data-[state=active]:bg-primary data-[state=active]:text-primary-foreground text-muted-foreground transition flex items-center gap-1.5"
          >
            <Bell size={12} />
            Unread
            {unread > 0 && (
              <span className="bg-primary-foreground/20 text-primary-foreground dark:bg-foreground/20 dark:text-foreground text-[11px] px-1.5 py-0.5 rounded-full leading-none">
                {unread}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger
            value="activity"
            className="flex-1 rounded-full text-xs data-[state=active]:bg-primary data-[state=active]:text-primary-foreground text-muted-foreground transition flex items-center gap-1.5"
          >
            <Activity size={12} />
            All Activity
          </TabsTrigger>
        </TabsList>

        <TabsContent value="unread" className="space-y-1">
          {isLoading ? (
            <LoadingRows />
          ) : unreadList.length > 0 ? (
            unreadList.map((n) => (
              <NotifCard
                key={n.id}
                n={n}
                onMarkRead={(id) => markRead.mutate(id)}
                pending={markRead.isPending && markRead.variables === n.id}
              />
            ))
          ) : (
            <EmptyState
              label="You're all caught up"
              hint="New activity from your campaigns and collaborations will appear here"
            />
          )}
        </TabsContent>

        <TabsContent value="activity" className="space-y-1">
          {isLoading ? (
            <LoadingRows />
          ) : list.length > 0 ? (
            notifications.map((n) => (
              <NotifCard
                key={n.id}
                n={n}
                onMarkRead={(id) => markRead.mutate(id)}
                pending={markRead.isPending && markRead.variables === n.id}
              />
            ))
          ) : (
            <EmptyState
              label="No activity yet"
              hint="Activity from your campaigns and collaborations will appear here"
            />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
