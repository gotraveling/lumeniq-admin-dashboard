/** Calls to /api/admin/direct (hotel-api /api/direct through the console proxy). */
export async function api(path: string, init?: RequestInit) {
  const r = await fetch(`/api/admin/direct/${path}`, { cache: 'no-store', ...init });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) throw new Error(j.error || j.message || `HTTP ${r.status}`);
  return j.data;
}

export const jsonInit = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

export type Plan = {
  id: number; room_type_id: number; name: string; meal_plan: string;
  cancellation_type: 'free_until' | 'non_refundable'; free_cancel_days: number | null; active: boolean;
};
export type Room = {
  id: number; name: string; description: string | null; max_adults: number; max_children: number;
  max_occupancy: number | null; bedrooms: number | null; bedding: string | null; size_sqm: string | null;
  amenities: string[]; images: { url: string }[]; total_units: number; active: boolean; plans: Plan[];
};
export type Property = {
  id: number; supplier_id: number; supplier_name: string; currency: string; supplier_public: boolean;
  name: string; property_type: 'hotel' | 'apartment'; address_line: string | null; city: string | null;
  region: string | null; postcode: string | null; country: string | null; latitude: number | null; longitude: number | null;
  star_rating: string | null; description: string | null; amenities: string[]; images: { url: string }[];
  check_in_time: string | null; check_out_time: string | null; contact_email: string | null; contact_phone: string | null;
  status: 'draft' | 'live'; linked_hotel_id: number | null; hotel_id: number | null; synced_at: string | null;
  sync_error: string | null; rooms: Room[];
};
