/** Both of these are public. They say where the Supabase project is, not how to get past its rules. */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

/** Real classes need a Supabase project. Without one, the demo still works. */
export const HAS_REAL_CLASSES = SUPABASE_URL !== "" && SUPABASE_PUBLISHABLE_KEY !== "";
