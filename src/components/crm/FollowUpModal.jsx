import { FolderOpen } from 'lucide-react';
import Modal from '../ui/Modal';
import LeadTasks from './lead-profile/LeadTasks';
import './lead-drawer.css';

/** «المتابعة» in the clients list: this client's tasks and a new one with its date and details, without opening the file */
export default function FollowUpModal({ lead, isAr, onClose, onOpenFile, members, canAssign, triggerToast, onUpdateLead, activeRole }) {
  return (
    <Modal
      open
      onClose={onClose}
      title={`${isAr ? 'متابعة' : 'Follow-up'}: ${lead.name || (isAr ? 'عميل بدون اسم' : 'Unnamed lead')}`}
      footer={<button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={onOpenFile}><FolderOpen size={15} aria-hidden="true" />{isAr ? 'افتح ملف العميل' : 'Open the file'}</button>}
    >
      <LeadTasks key={lead.id} lead={lead} isAr={isAr} members={members} canAssign={canAssign} triggerToast={triggerToast} onUpdateLead={onUpdateLead} activeRole={activeRole} title={isAr ? 'المهام المفتوحة' : 'Open tasks'} formOpen />
    </Modal>
  );
}
