import 'server-only';
import { NextResponse } from 'next/server';
import { OdooError } from './odoo';

export function failed(e: unknown): NextResponse {
  if (e instanceof OdooError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error('[enquiries]', e instanceof Error ? e.message : e);
  return NextResponse.json({ error: 'Something went wrong. Try again.' }, { status: 500 });
}

/** Emailing clients from the console is off until ENQUIRY_EMAIL=on is set in cloudbuild.yaml. */
export const emailOn = () => process.env.ENQUIRY_EMAIL === 'on';

export const enquiryId = (v: string) => (/^\d{1,9}$/.test(v) && Number(v) > 0 ? Number(v) : null);
export const badId = () => NextResponse.json({ error: 'That is not an enquiry number.' }, { status: 400 });
