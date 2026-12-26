import { useEffect, useState } from 'react';
import { getAreas } from '../utils/areasData';

/** The CRM's area list, refreshed when it loads from the cloud or a manager changes it */
export default function useAreas() {
  const [areas, setAreas] = useState(getAreas);
  useEffect(() => {
    const refresh = () => setAreas(getAreas());
    window.addEventListener('oneline_areas_updated', refresh);
    return () => window.removeEventListener('oneline_areas_updated', refresh);
  }, []);
  return areas;
}
