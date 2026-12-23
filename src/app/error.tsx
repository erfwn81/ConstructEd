"use client";

import { Button, ButtonLink } from "@/components/ui/button.tsx";

/** Anything unexpected, with a way out. */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="surface-deep flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-extrabold">This page stopped working</h1>
      <p className="max-w-sm">Try it again first. If that doesn&apos;t help, start from the home page.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button look="white" onClick={retry}>
          Try again
        </Button>
        <ButtonLink look="outlineOnDeep" href="/">
          Go to the home page
        </ButtonLink>
      </div>
    </main>
  );
}
