import { nameNote } from '../../utils/contactValidation';
import { useEffect, useRef } from 'react';
import { Save, X } from 'lucide-react';
import { PROPERTY_TYPES } from '../../data/propertiesData';
import { getAreas } from '../../utils/areasData';
import { isKnownArea } from '../../utils/areaLookup';
import useBodyScrollLock from '../../hooks/useBodyScrollLock';
import AreaOptions from '../common/AreaOptions';
import DeskOptions from './DeskOptions';

export default function EditLeadModal({
  people = [],
  handleSaveLeadEdits,
  isAr,
  leadFormData,
  setEditingLead,
  setLeadFormData,
  userRole = 'super_admin'
}) {
  useBodyScrollLock(true);
  const mouseDownOnBackdropRef = useRef(false);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setEditingLead(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setEditingLead]);

  return (
    <div
      className="track-modal-backdrop"
      onMouseDown={(e) => { mouseDownOnBackdropRef.current = e.target === e.currentTarget; }}
      onClick={(e) => {
        if (e.target === e.currentTarget && mouseDownOnBackdropRef.current) setEditingLead(null);
      }}
    >
      <div
        className="property-form-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-lead-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '640px', width: '95%' }}
      >
        <div className="modal-form-header">
          <h3 id="edit-lead-title">{isAr ? 'تعديل وتصحيح بيانات العميل' : 'Edit Lead Details'}</h3>
          <button type="button" className="drawer-close-btn" onClick={() => setEditingLead(null)} aria-label={isAr ? 'إغلاق' : 'Close'}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSaveLeadEdits} className="property-cms-form">
          <div className="cms-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
            <div className="form-group-item">
              <label>{isAr ? 'اسم العميل *' : 'Full Name *'}</label>
              <input
                type="text"
                value={leadFormData.name}
                onChange={(e) => setLeadFormData({ ...leadFormData, name: e.target.value })}
                required
              />
              {nameNote(leadFormData.name, isAr) && <small role="note" style={{ color: 'var(--ui-warning)' }}>{nameNote(leadFormData.name, isAr)}</small>}
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'رقم الهاتف الأساسي' : 'Phone'}</label>
              <input
                type="tel"
                dir="ltr"
                inputMode="tel"
                value={leadFormData.phone}
                onChange={(e) => setLeadFormData({ ...leadFormData, phone: e.target.value })}
              />
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'رقم الواتساب * (أو رقم الهاتف)' : 'WhatsApp * (or Phone)'}</label>
              <input
                type="tel"
                dir="ltr"
                inputMode="tel"
                value={leadFormData.whatsapp}
                onChange={(e) => setLeadFormData({ ...leadFormData, whatsapp: e.target.value })}
                required={!leadFormData.phone?.trim()}
              />
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'نوع الطلب' : 'Lead Type'}</label>
              <select
                value={leadFormData.type}
                aria-label={isAr ? 'نوع الطلب' : 'Request type'}
                onChange={(e) => setLeadFormData({ ...leadFormData, type: e.target.value })}
              >
                <option value="buyer">{isAr ? 'طلب شراء' : 'Buyer'}</option>
                <option value="seller">{isAr ? 'عرض بيع' : 'Seller'}</option>
                <option value="broker">{isAr ? 'وسيط عقاري' : 'Broker'}</option>
                <option value="investor">{isAr ? 'مستثمر' : 'Investor'}</option>
                <option value="account">{isAr ? 'حساب جديد (لم يحدد)' : 'Account only'}</option>
                <option value="request">{isAr ? 'طلب مخصص' : 'Special Request'}</option>
              </select>
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'الموقع / المنطقة بسوهاج * (إلزامي)' : 'Target Area in Sohag * (Required)'}</label>
              <select
                value={isKnownArea(leadFormData.area, getAreas()) ? leadFormData.area : ''}
                aria-label={isAr ? 'المنطقة' : 'Area'}
                onChange={(e) => setLeadFormData({ ...leadFormData, area: e.target.value })}
                required
              >
                {/* A saved area that was deleted from the CRM shows as such instead of the first area */}
                <option value="" disabled>{leadFormData.area && !isKnownArea(leadFormData.area, getAreas()) ? (isAr ? 'المنطقة المحفوظة اتمسحت، اختار منطقة' : 'Saved area was deleted, choose one') : (isAr ? 'اختار المنطقة' : 'Choose an area')}</option>
                <AreaOptions areas={getAreas()} isAr={isAr} includeAll={false} />
              </select>
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'العقارات المهتم بها / نوع العقار * (إلزامي)' : 'Interested Property Type * (Required)'}</label>
              <select
                value={leadFormData.propertyType}
                aria-label={isAr ? 'نوع العقار' : 'Property type'}
                onChange={(e) => setLeadFormData({ ...leadFormData, propertyType: e.target.value })}
                required
              >
                {PROPERTY_TYPES.filter(t => t.id !== 'all').map(t => (
                  <option key={t.id} value={t.id}>{isAr ? t.name_ar : t.name_en}</option>
                ))}
              </select>
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'الميزانية / السعر المتوقع (ج.م)' : 'Budget / Price (EGP)'}</label>
              <input
                type="text"
                value={leadFormData.budget}
                onChange={(e) => setLeadFormData({ ...leadFormData, budget: e.target.value })}
                placeholder="مثال: 3,000,000"
              />
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'حالة المتابعة' : 'Status'}</label>
              <select
                value={leadFormData.status}
                aria-label={isAr ? 'الحالة' : 'Status'}
                onChange={(e) => setLeadFormData({ ...leadFormData, status: e.target.value })}
              >
                <option value="new">{isAr ? 'عميل محتمل' : 'Lead'}</option>
                <option value="contacted">{isAr ? 'مؤهل' : 'Qualified'}</option>
                <option value="site_visit">{isAr ? 'اجتماع / معاينة' : 'Meeting / viewing'}</option>
                <option value="negotiating">{isAr ? 'تفاوض' : 'Negotiation'}</option>
                <option value="closing">{isAr ? 'إغلاق (توقيع وحجز)' : 'Closing'}</option>
                <option value="closed">{isAr ? 'إغلاق' : 'Closed'}</option>
                <option value="lost">{isAr ? 'صفقة خسرانة' : 'Lost'}</option>
                <option value="inactive">{isAr ? 'غير متفاعل' : 'Unresponsive'}</option>
              </select>
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'البريد الإلكتروني' : 'Email Address'}</label>
              <input
                type="email"
                value={leadFormData.email}
                onChange={(e) => setLeadFormData({ ...leadFormData, email: e.target.value })}
                placeholder="client@example.com"
                style={{ direction: 'ltr', textAlign: 'left' }}
              />
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'مصدر العميل' : 'Lead Source'}</label>
              <input
                type="text"
                value={leadFormData.source}
                onChange={(e) => setLeadFormData({ ...leadFormData, source: e.target.value })}
                placeholder="Facebook, Direct, WhatsApp..."
              />
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'درجة الاهتمام' : 'Temperature'}</label>
              <select
                value={leadFormData.temperature}
                aria-label={isAr ? 'درجة الاهتمام' : 'Temperature'}
                onChange={(e) => setLeadFormData({ ...leadFormData, temperature: e.target.value })}
              >
                <option value="">{isAr ? 'غير محدد' : 'Not set'}</option>
                <option value="hot">{isAr ? 'ساخن' : 'Hot'}</option>
                <option value="warm">{isAr ? 'متوسط' : 'Warm'}</option>
                <option value="cold">{isAr ? 'بارد' : 'Cold'}</option>
              </select>
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'موعد المتابعة القادم' : 'Next Follow-Up Date & Time'}</label>
              <input
                type="datetime-local"
                value={leadFormData.nextFollowUpAt}
                onChange={(e) => setLeadFormData({ ...leadFormData, nextFollowUpAt: e.target.value })}
                style={{ direction: 'ltr' }}
              />
            </div>

            <div className="form-group-item">
              <label>{isAr ? 'المستشار المسؤول' : 'Assigned Agent'}</label>
              <select
                value={leadFormData.assignedTo}
                aria-label={isAr ? 'المسؤول' : 'Owner'}
                onChange={(e) => setLeadFormData({ ...leadFormData, assignedTo: e.target.value })}
              >
                {/* The CRM's real teams (إدارة المنظومة → الفرق), not a fixed English list */}
                <DeskOptions role={userRole} current={leadFormData.assignedTo || 'Unassigned'} lang={isAr ? 'ar' : 'en'} people={people} />
              </select>
            </div>
          </div>

          <div className="form-group-item" style={{ marginTop: '12px' }}>
            <label>{isAr ? 'ملاحظات العقد والاتصال' : 'Notes'}</label>
            <textarea
              rows="3"
              className="form-input"
              style={{ width: '100%', resize: 'vertical' }}
              value={leadFormData.notes}
              onChange={(e) => setLeadFormData({ ...leadFormData, notes: e.target.value })}
              placeholder="سجل نتائج المكالمات وملاحظات العميل هنا..."
            />
          </div>

          <div className="cms-modal-actions" style={{ marginTop: '20px' }}>
            <button type="button" className="btn btn-outline" onClick={() => setEditingLead(null)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="submit" className="btn btn-primary">
              <Save size={16} />
              <span>{isAr ? 'حفظ التعديلات' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>

  );
}
