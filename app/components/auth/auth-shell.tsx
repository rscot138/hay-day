import Link from "next/link";
import RoundBale from "@/components/RoundBale";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export function AuthShell({
  title,
  description,
  children
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-screen pb-24">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6 lg:py-7">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/decision"
            className="flex min-w-0 items-center gap-3 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-card">
              <RoundBale className="h-10 w-10" />
            </span>
            <span className="text-[13px] font-bold uppercase tracking-[0.16em] text-primary">
              Hay Days
            </span>
          </Link>
          <Button
            asChild
            size="sm"
            variant="outline"
            className="rounded-lg border-border/70 bg-card shadow-card"
          >
            <Link href="/decision">Try forecast</Link>
          </Button>
        </header>

        <Card className="w-full max-w-md self-center rounded-2xl shadow-lift">
          <CardHeader className="p-6 pb-3">
            <CardTitle className="text-2xl font-bold">{title}</CardTitle>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {description}
            </p>
          </CardHeader>
          <CardContent className="p-6 pt-3">{children}</CardContent>
        </Card>

        <p className="max-w-md self-center text-center text-xs text-muted-foreground">
          Your Hay Days account is separate from other Homestead Commerce products.
        </p>
      </div>
    </main>
  );
}
