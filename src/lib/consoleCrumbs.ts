'use client';

/**
 * Names for the console's top breadcrumb. The shell builds crumbs from the
 * URL, so a detail page shows ids ("Suppliers / 1 / Properties / 2"). A page
 * that knows the names publishes them here, keyed by path:
 *
 *   useCrumbNames({ '/console/suppliers/1': 'Go Travel',
 *                   '/console/suppliers/1/properties': null,   // hide
 *                   '/console/suppliers/1/properties/2': 'Beach House' });
 *
 * A string renames that crumb, null leaves it out. Names clear when the page
 * unmounts.
 */

import { useEffect, useState } from 'react';

type Names = Record<string, string | null>;
const EVENT = 'console:crumb-names';
let current: Names = {};

function publish(next: Names) {
  current = next;
  window.dispatchEvent(new CustomEvent(EVENT));
}

/** For pages: set names while mounted. Pass a stable value (e.g. useMemo). */
export function useCrumbNames(names: Names | null) {
  const key = JSON.stringify(names || {});
  useEffect(() => {
    if (!names) return;
    publish(JSON.parse(key));
    return () => publish({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** For the shell: the names in force. */
export function useCrumbNameMap(): Names {
  const [names, setNames] = useState<Names>(current);
  useEffect(() => {
    const on = () => setNames({ ...current });
    window.addEventListener(EVENT, on);
    on();
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return names;
}
