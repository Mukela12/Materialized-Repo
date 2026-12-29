import { Link } from "wouter";
import { ChevronRight } from "lucide-react";

/** One row of a settings-style list: icon, page name, chevron. */
export function MenuRow({
  label,
  icon: Icon,
  path,
  testId,
  last = false,
}: {
  label: string;
  icon: React.ElementType;
  path: string;
  testId: string;
  last?: boolean;
}) {
  return (
    <Link href={path}>
      <div
        className={`flex items-center gap-4 px-4 py-3.5 hover-elevate cursor-pointer ${
          !last ? "border-b border-border" : ""
        }`}
        data-testid={testId}
      >
        <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
          <Icon className="h-4 w-4 text-muted-foreground" />
        </div>
        <span className="flex-1 text-sm font-medium">{label}</span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
      </div>
    </Link>
  );
}
