import { useEffect, useState } from 'react';
import { fetchClientOtherRequests } from '../firebaseLazy';

const NONE = [];

/** The client's other requests across all time (the live list holds only the newest). Read once per opened file */
export default function useClientHistory(lead) {
  const id = lead?.id || '';
  const phone = lead?.phone || lead?.whatsapp || '';
  const key = id && phone && !/\*/.test(phone) ? `${id}|${phone}` : '';
  const [state, setState] = useState({ key: '', leads: NONE });
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    fetchClientOtherRequests(phone, id)
      .then((leads) => { if (live) setState({ key, leads: leads || NONE }); })
      .catch(() => { if (live) setState({ key, leads: NONE }); });
    return () => { live = false; };
  }, [key, id, phone]);
  return { leads: state.key === key ? state.leads : NONE, loading: Boolean(key) && state.key !== key };
}
