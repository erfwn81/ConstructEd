import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

const TRY_AGAIN_MS = 5_000;

/** Channels on their way out. The library allows one channel per name at a time. */
const leaving = new Map<string, Promise<unknown>>();

/**
 * Listens to one private channel until the returned function is called. After
 * an error the library joins again by itself. When the server closes the
 * channel, for example because a laptop slept past the end of its sign-in, the
 * library gives up and this starts over.
 */
export function listen(
  client: SupabaseClient,
  name: string,
  onEvent: Readonly<Record<string, (payload: { id?: string }) => void>>,
  onJoined: (isJoined: boolean) => void,
): () => void {
  let channel: RealtimeChannel | null = null;
  let isStopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const start = async () => {
    await leaving.get(name);
    // The channel is private, so the sign-in has to arrive with the question.
    await client.realtime.setAuth();
    if (isStopped) return;
    channel = client.channel(name, { config: { private: true } });
    for (const [event, act] of Object.entries(onEvent)) {
      channel.on("broadcast", { event }, ({ payload }) => act((payload ?? {}) as { id?: string }));
    }
    channel.subscribe((status) => {
      if (isStopped) return;
      onJoined(status === "SUBSCRIBED");
      if (status === "CLOSED") tryAgain();
    });
  };
  const tryAgain = () => {
    clearTimeout(retry);
    retry = setTimeout(() => void start().catch(tryAgain), TRY_AGAIN_MS);
  };
  void start().catch(tryAgain);

  return () => {
    isStopped = true;
    clearTimeout(retry);
    if (!channel) return;
    const gone = client.removeChannel(channel).catch(() => {}).finally(() => {
      if (leaving.get(name) === gone) leaving.delete(name);
    });
    leaving.set(name, gone);
  };
}
