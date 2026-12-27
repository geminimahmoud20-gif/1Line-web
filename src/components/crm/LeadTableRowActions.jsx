import RowMenu from './RowMenu';
import { firstContactPatch, isSellerLead } from '../../utils/crmLeadViews';
import { auditContactUse } from '../../utils/contactAudit';
import {
  Phone,
  MessageSquare,
  User,
  Edit3,
  Send,
  Building,
  UserPlus,
  Archive,
  Trash2
} from 'lucide-react';

export default function LeadTableRowActions({
  lead,
  isAr = true,
  canEdit = true,
  isSuperAdmin = false,
  canArchive = false,
  labels = false,
  onWhatsAppClick,
  onViewingProfileLead,
  onOpenEditLead,
  onDispatchLeadClick,
  onConvertToProperty,
  canClaimLead,
  handleClaimLead,
  onUpdateLead,
  triggerToast,
  handleDeleteLeadClick
}) {
  return (
    <div className="crm-action-group">
      {/* Call: one tap, and it counts as the first reply (same as the drawer's call button) */}
      {(lead.phone || lead.whatsapp) && (
        <a
          href={`tel:${String(lead.phone || lead.whatsapp).replace(/[^0-9+]/g, '')}`}
          className={labels ? 'lc-btn is-call' : 'crm-icon-btn is-call'}
          onClick={(e) => {
            e.stopPropagation();
            auditContactUse(lead, 'call');
            if (onUpdateLead) {
              const at = new Date().toISOString();
              const patch = firstContactPatch(lead, at) || { lastActivityAt: at };
              onUpdateLead(lead.id, { ...patch, _logAction: 'اتصال بالعميل' }, lead.version);
            }
          }}
          title={isAr ? 'اتصل بالعميل' : 'Call'}
          aria-label={isAr ? `اتصل بـ ${lead.name || 'العميل'}` : `Call ${lead.name || 'client'}`}
        >
          <Phone size={labels ? 18 : 16} />{labels && <span>{isAr ? 'اتصال' : 'Call'}</span>}
        </a>
      )}

      {/* WhatsApp Direct Contact */}
      <button
        type="button"
        className={labels ? 'lc-btn is-whatsapp' : 'crm-icon-btn is-whatsapp'}
        onClick={() => onWhatsAppClick?.(lead)}
        title={isAr ? 'محادثة العميل مباشرة عبر واتساب' : 'WhatsApp'}
        aria-label={isAr ? `واتساب ${lead.name || 'العميل'}` : `WhatsApp ${lead.name || 'client'}`}
      >
        <MessageSquare size={labels ? 18 : 16} />{labels && <span>{isAr ? 'واتساب' : 'WhatsApp'}</span>}
      </button>

      {/* Secondary Actions: Clean Context Menu */}
      <RowMenu
        isAr={isAr}
        label={isAr ? 'إجراءات إضافية' : 'More actions'}
        items={[
          { id: 'profile', icon: <User size={13} />, label: isAr ? 'ملف العميل' : 'Client profile', onSelect: () => onViewingProfileLead?.(lead) },
          canEdit && { id: 'edit', icon: <Edit3 size={13} />, label: isAr ? 'تعديل البيانات' : 'Edit Lead', onSelect: () => onOpenEditLead?.(lead) },
          canEdit && { id: 'dispatch', icon: <Send size={13} />, label: isAr ? 'إحالة لمسؤول مبيعات' : 'Dispatch', onSelect: () => onDispatchLeadClick?.(lead) },
          onConvertToProperty && canEdit && isSellerLead(lead) && { id: 'convert', icon: <Building size={13} />, label: isAr ? 'تحويل لعقار معروض' : 'Convert', onSelect: () => onConvertToProperty(lead) },
          canClaimLead?.(lead) && { id: 'claim', icon: <UserPlus size={13} />, label: isAr ? 'استلام العميل' : 'Claim', onSelect: () => handleClaimLead?.(lead.id) },
          canEdit && canArchive && {
            id: 'archive',
            icon: <Archive size={13} />,
            label: lead.isArchived ? (isAr ? 'استعادة من الأرشيف' : 'Unarchive') : (isAr ? 'أرشفة العميل' : 'Archive'),
            onSelect: () => {
              const prevArchived = !!lead.isArchived;
              const newStatus = !prevArchived;
              if (onUpdateLead) onUpdateLead(lead.id, { isArchived: newStatus, lastActivityAt: new Date().toISOString() }, lead.version);
              triggerToast?.(
                isAr ? (newStatus ? 'تم نقل العميل للأرشيف' : 'تم استعادة العميل من الأرشيف') : (newStatus ? 'Lead archived' : 'Lead restored'),
                'info',
                {
                  onUndo: () => {
                    if (onUpdateLead) onUpdateLead(lead.id, { isArchived: prevArchived, lastActivityAt: new Date().toISOString() }, (lead.version || 0) + 1);
                  },
                  undoLabel: isAr ? 'تراجع' : 'Undo',
                  duration: 6000
                }
              );
            }
          },
          isSuperAdmin && { id: 'delete', separator: true, danger: true, icon: <Trash2 size={13} />, label: isAr ? 'حذف العميل نهائياً' : 'Delete', onSelect: () => handleDeleteLeadClick?.(lead.id, lead.name) }
        ]}
      />
    </div>
  );
}
