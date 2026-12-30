import Link from "next/link";
import { Wheat } from "lucide-react";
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
    <main className="flex min-h-screen flex-col items-center px-4 py-8 sm:justify-center sm:px-6">
      <header className="mb-6 flex w-full max-w-md items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-md font-bold text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
        >
          <Wheat aria-hidden="true" className="h-6 w-6" />
          <span>Hay Days</span>
        </Link>
        <Button asChild size="sm" variant="ghost">
          <Link href="/decision">Try forecast</Link>
        </Button>
      </header>

      <Card className="w-full max-w-md rounded-2xl shadow-lift">
        <CardHeader className="p-6 pb-3">
          <CardTitle className="text-2xl font-bold">{title}</CardTitle>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        </CardHeader>
        <CardContent className="p-6 pt-3">{children}</CardContent>
      </Card>

      <p className="mt-6 max-w-md text-center text-xs text-muted-foreground">
        Your Hay Days account is separate from other Homestead Commerce products.
      </p>
    </main>
  );
}
