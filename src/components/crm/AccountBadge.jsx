import { UserCheck, UserX } from 'lucide-react';
import { Badge } from '../ui';

/** «له حساب» next to a client. 'no' shows only where asked (showNo); 'unknown' never shows, so a failed check is not read as «no» */
export default function AccountBadge({ status, isAr = true, showNo = false }) {
  if (status === 'yes') {
    return <Badge tone="accent" icon={<UserCheck size={12} aria-hidden="true" />} title={isAr ? 'مسجّل حساب على المنصة' : 'Registered on the site'}>{isAr ? 'له حساب' : 'Has account'}</Badge>;
  }
  if (status === 'no' && showNo) {
    return <Badge icon={<UserX size={12} aria-hidden="true" />} title={isAr ? 'الرقم ده مش مسجّل حساب على المنصة' : 'This number has no account on the site'}>{isAr ? 'مالوش حساب' : 'No account'}</Badge>;
  }
  return null;
}
