import { supabaseAdmin } from '@/lib/supabase';

// User lookups by email/username, done with one `.eq()` per column instead
// of `.or(\`email.eq.${x},username.eq.${x}\`)`. Interpolating user input into
// a PostgREST `.or()` string lets a crafted value (commas, parentheses,
// operators) add its own filter clauses, so never do that with input that
// isn't already a validated UUID.

export class UserLookupError extends Error {}

type LookupColumn = 'email' | 'username';

async function findOneBy(column: LookupColumn, value: string, columns: string): Promise<Record<string, any> | null> {
  const { data, error } = await supabaseAdmin.from('users').select(columns).eq(column, value).limit(1);
  if (error) {
    throw new UserLookupError(`users lookup by ${column} failed: ${error.message}`);
  }
  return Array.isArray(data) && data.length > 0 ? data[0] : null;
}

/**
 * Finds the user a login identifier refers to. An email match wins over a
 * username match, so a username that happens to equal someone else's email
 * can never shadow that account.
 */
export async function findUserByLoginIdentifier(identifier: string, columns = '*') {
  return (await findOneBy('email', identifier, columns)) ?? (await findOneBy('username', identifier, columns));
}

/** True if an account other than `exceptUserId` already uses this email. */
export async function isEmailTaken(email: string, exceptUserId?: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from('users').select('id').eq('email', email).limit(2);
  if (error) {
    throw new UserLookupError(`users lookup by email failed: ${error.message}`);
  }
  return (data ?? []).some((row: { id: string }) => row.id !== exceptUserId);
}

/** True if any user already has this email or this username. */
export async function isEmailOrUsernameTaken(email: string, username: string): Promise<boolean> {
  if (await findOneBy('email', email, 'id')) return true;
  return (await findOneBy('username', username, 'id')) !== null;
}
