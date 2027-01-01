import { useId, useState } from 'react';
import { outcomeById } from '../../utils/stageGate';
import { Modal, Button, Textarea } from '../ui';

const EN = {
  reached: 'Reached', interested: 'Interested and looking', viewing_set: 'Viewing booked', viewing_done: 'Viewing done',
  offer: 'Offer made', agreed: 'Agreed / reserved', callback: 'Asked to call later', no_answer: 'No answer'
};

/** «حصل إيه؟» before a client moves: the stage opens on what really happened, so nothing is picked beforehand */
export default function StageOutcomeModal({ lead, stageName, choices, isAr, onConfirm, onCancel }) {
  const [picked, setPicked] = useState('');
  const [note, setNote] = useState('');
  const formId = useId();

  return (
    <Modal
      open
      onClose={onCancel}
      size="sm"
      title={isAr ? 'حصل إيه مع العميل؟' : 'What happened with the client?'}
      description={isAr ? `${lead?.name || 'العميل'} هينتقل لـ «${stageName}»` : `${lead?.name || 'Client'} moves to ${stageName}`}
      closeLabel={isAr ? 'إغلاق' : 'Close'}
      footer={(
        <>
          <Button variant="secondary" onClick={onCancel}>{isAr ? 'لسه، سيبه مكانه' : 'Not yet, leave it'}</Button>
          <Button type="submit" form={formId} disabled={!picked}>{isAr ? 'سجّل وانقل' : 'Save and move'}</Button>
        </>
      )}
    >
      <form id={formId} onSubmit={(e) => { e.preventDefault(); if (picked) onConfirm(picked, note.trim()); }}>
        <div className="crm-lost-reasons" role="radiogroup" aria-label={isAr ? 'اللي حصل' : 'Outcome'}>
          {choices.map((id) => (
            <label key={id} className={`crm-lost-reason ${picked === id ? 'is-active' : ''}`}>
              <input type="radio" name="stage-outcome" value={id} checked={picked === id} onChange={() => setPicked(id)} />
              <span>{isAr ? outcomeById(id)?.ar : EN[id] || id}</span>
            </label>
          ))}
        </div>
        <Textarea className="crm-lost-note" label={isAr ? 'تفاصيل (اختياري)' : 'Details (optional)'} rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </form>
    </Modal>
  );
}
