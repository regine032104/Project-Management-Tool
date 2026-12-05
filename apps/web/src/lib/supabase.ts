import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const wanted = process.env.NEXT_PUBLIC_COHIVRA_CLOUD === "1";

/** null (the default) means the personal mode: no account, everything saved on this device. */
export const supabase: SupabaseClient | null = wanted && url && key ? createClient(url, key) : null;
