import { Button, Modal } from '../ui';

const timeOf = (raw, isAr) => {
  // updatedAt is a Firestore Timestamp on cloud leads, an ISO string on older ones
  const when = typeof raw?.toDate === 'function' ? raw.toDate() : new Date(typeof raw?.seconds === 'number' ? raw.seconds * 1000 : raw || NaN);
  return Number.isNaN(when.getTime()) ? '' : when.toLocaleTimeString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', { hour: '2-digit', minute: '2-digit' });
};

/** A colleague saved this client first: keep theirs, or write this one over it. Nothing is saved until one is chosen. */
export default function ConcurrencyConflictModal({ isOpen, conflictData, onReload, onOverwrite, onClose, isAr = true }) {
  if (!isOpen || !conflictData) return null;
  const L = (ar, en) => (isAr ? ar : en);
  const who = conflictData.currentEntity?.lastEditedBy || conflictData.heldBy || L('زميلك', 'A colleague');
  const at = timeOf(conflictData.currentEntity?.updatedAt, isAr);
  return (
    <Modal
      open
      size="sm"
      onClose={onClose}
      closeLabel={L('إغلاق', 'Close')}
      title={L('زميلك عدّل العميل ده قبلك', 'A colleague changed this client first')}
      footer={(
        <>
          <Button variant="ghost" onClick={onOverwrite}>{L('احفظ بتاعي مكانه', 'Save mine over it')}</Button>
          <Button onClick={onReload}>{L('سيب تعديله', 'Keep theirs')}</Button>
        </>
      )}
    >
      <p>{L(`${who} حفظ تعديل${at ? ` الساعة ${at}` : ''}. تعديلك لسه ماتسجّلش. لو حفظته دلوقتي هيتكتب مكان اللي غيّره.`, `${who} saved a change${at ? ` at ${at}` : ''}. Yours is not saved yet; saving it now replaces theirs.`)}</p>
    </Modal>
  );
}
