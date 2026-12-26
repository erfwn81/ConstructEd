/** The app's type check covers these files too, and it has never heard of Deno. */
declare const Deno: { readonly env: { get(name: string): string | undefined } };

/** One of the function's environment variables. An empty one counts as missing. */
export function readSetting(name: string): string | undefined {
  return Deno.env.get(name) || undefined;
}

export function needSetting(name: string): string {
  const value = readSetting(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
