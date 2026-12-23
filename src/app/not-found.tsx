import { ButtonLink } from "@/components/ui/button.tsx";

export default function NotFound() {
  return (
    <main className="surface-deep flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-extrabold">There&apos;s no page here</h1>
      <p className="max-w-sm">The link may be old or missing a piece. Start from the home page instead.</p>
      <ButtonLink href="/" look="white">
        Go to the home page
      </ButtonLink>
    </main>
  );
}
