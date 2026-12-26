/** One model that Supabase runs inside its functions. */
interface Model {
  run(text: string, options: { mean_pool: true; normalize: true }): Promise<number[]>;
}
declare const Supabase: { readonly ai: { readonly Session: new (name: "gte-small") => Model } };

/** Loading it takes a second or so, and using it 60 ms, so it stays loaded between requests. */
let model: Model | undefined;

/**
 * What some words mean, as 384 numbers. They come out at length 1, so how alike
 * two texts are is just likeness() of their numbers. The model knows English
 * only. It runs in this very function, so the words don't go anywhere else.
 */
export async function findMeaning(text: string): Promise<number[]> {
  try {
    model ??= new Supabase.ai.Session("gte-small");
    return await model.run(text, { mean_pool: true, normalize: true });
  } catch (error) {
    // A model that didn't load never will, so the next request gets a new one.
    model = undefined;
    throw error;
  }
}

/** The same measure that the database uses: 1 for the same meaning, less for others. */
export function likeness(a: readonly number[], b: readonly number[]): number {
  return a.reduce((sum, value, i) => sum + value * b[i]!, 0);
}
