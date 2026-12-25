import { useState, useRef } from 'react';
import useTeamMembers from '../../../hooks/useTeamMembers';
import { formChanges, same } from '../../../utils/leadSave';
import { assigneeValue, assignmentUpdates } from '../../../utils/assignees';
import { isSellerLead } from '../../../utils/crmLeadViews';
import { askingPriceOf } from '../../../utils/leadPipeline';
import { isValidPhoneNumber } from '../../../utils/securityShield';
import { phoneProblem } from '../../../utils/contactValidation';
import CustomerOverviewTab from '../lead-profile/CustomerOverviewTab';
import '../client-profile.css';

const AVAILABLE_TAGS = [
  { id: 'vip', name_ar: 'VIP كاش', name_en: 'VIP Cash' },
  { id: 'expat', name_ar: 'مغترب بالخليج', name_en: 'Gulf Expat' },
  { id: 'investor', name_ar: 'مستثمر تجاري', name_en: 'Commercial Investor' },
  { id: 'urgent', name_ar: 'مستعجل للشراء', name_en: 'Urgent Buyer' },
  { id: 'installment', name_ar: 'يفضل التقسيط', name_en: 'Installments Preferred' },
  { id: 'negotiator', name_ar: 'مفاوض جاد', name_en: 'Serious Negotiator' }
];

// An owner selling a property gets tags that describe an owner; the stored value is the Arabic name, as before
const OWNER_TAGS = [
  { id: 'vip', name_ar: 'VIP', name_en: 'VIP' },
  { id: 'expat', name_ar: 'مغترب بالخليج', name_en: 'Gulf Expat' },
  { id: 'direct_owner', name_ar: 'مالك مباشر', name_en: 'Direct owner' },
  { id: 'broker', name_ar: 'وسيط عقاري', name_en: 'Real estate broker' },
  { id: 'quick_sale', name_ar: 'عايز يبيع بسرعة', name_en: 'Quick sale' },
  { id: 'installment', name_ar: 'يقبل التقسيط', name_en: 'Accepts installments' },
  { id: 'negotiator', name_ar: 'مفاوض جاد', name_en: 'Serious Negotiator' }
];

/** The boxes as they are filled in from the client */
const formOf = (lead) => {
  const seller = isSellerLead(lead || {});
  return {
    name: lead?.name || '',
    phone: lead?.phone || '',
    whatsapp: lead?.whatsapp || lead?.phone || '',
    altPhone: lead?.altPhone || '',
    cityOrExpat: (!lead?.cityOrExpat || lead?.cityOrExpat === 'undefined') ? 'سوهاج' : lead.cityOrExpat,
    type: lead?.type || 'buyer',
    status: lead?.status || 'new',
    temperature: lead?.temperature || '',
    assignedTo: assigneeValue(lead || {}),
    // An owner's «budget» is the price he asks for the property
    budget: seller ? (askingPriceOf(lead || {}) || lead?.details?.budget || '') : (lead?.details?.budget || lead?.details?.expectedPrice || ''),
    // No saved area stays empty (it used to become 'east', saved back on the next edit)
    area: (!lead?.details?.area || lead?.details?.area === 'undefined') ? (lead?.area || '') : lead.details.area,
    propertyType: (!lead?.details?.propertyType || lead?.details?.propertyType === 'undefined') ? 'apartment' : lead.details.propertyType,
    size: lead?.details?.size || '',
    floor: lead?.details?.floor || '',
    rooms: lead?.details?.rooms || '',
    downPayment: lead?.details?.downPayment || lead?.downPayment || '',
    monthlyInstallment: lead?.details?.monthlyInstallment || lead?.monthlyInstallment || '',
    purpose: lead?.details?.purpose || lead?.details?.reasonForBuying || '',
    financing: lead?.financing || 'cash',
    tags: Array.isArray(lead?.tags) ? lead.tags : [],
    nextActionDate: lead?.nextActionDate || '',
    nextActionNote: lead?.nextActionNote || lead?.followUp || ''
  };
};

/**
 * «التفاصيل»: the client's own data (phones, city, budget, area, temperature, owner, tags) as one form, view first,
 * edit on demand. It used to live in a separate full-profile window; the drawer is the only client screen now.
 */
export default function ClientDetails({ lead, onUpdateLead, isAr, lang, triggerToast, userRole }) {
  const [isEditing, setIsEditing] = useState(false);
  const isSubmittingRef = useRef(false);
  const seller = isSellerLead(lead || {});
  const teamMembers = useTeamMembers(lead ? [lead] : []);
  const [formData, setFormData] = useState(() => formOf(lead));

  const [filled, setFilled] = useState(formData); // as the boxes were first filled in, or last saved
  const [openedVersion, setOpenedVersion] = useState(lead?.version || 1);

  const handleToggleTag = (tagText) => {
    const current = formData.tags || [];
    setFormData({ ...formData, tags: current.includes(tagText) ? current.filter((t) => t !== tagText) : [...current, tagText] });
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    const toast = (m, t = 'error') => triggerToast?.(m, t);
    const name = (formData.name || '').trim();
    const whatsapp = (formData.whatsapp || formData.phone || '').trim();
    if (!name) return toast(isAr ? 'اسم العميل إلزامي!' : 'Name is required!');
    if (!whatsapp) return toast(isAr ? 'رقم الواتساب إلزامي!' : 'WhatsApp number is required!');
    if (formData.phone && !isValidPhoneNumber(formData.phone)) return toast(`${isAr ? 'الرقم الأساسي' : 'Primary phone'}: ${phoneProblem(formData.phone, null, isAr)}`);
    if (!isValidPhoneNumber(whatsapp)) return toast(`${isAr ? 'الواتساب' : 'WhatsApp'}: ${phoneProblem(whatsapp, null, isAr)}`);
    if (!formData.area) return toast(isAr ? 'حدد المنطقة!' : 'Area is required!');
    if (!formData.propertyType) return toast(isAr ? 'حدد نوع العقار!' : 'Property type is required!');
    try {
      isSubmittingRef.current = true;
      // Not `seller` (computed from the lead as it was before this edit): a type change in this same save
      // (buyer → seller or back) must land the asking-price fields under the new type right away.
      const priceOf = (form) => (isSellerLead({ ...lead, type: form.type }) ? askingPriceOf({ askingPrice: form.budget }) : 0);
      const toSave = (form) => ({
        name: (form.name || '').trim(),
        phone: (form.phone || '').trim() || (form.whatsapp || form.phone || '').trim(),
        whatsapp: (form.whatsapp || form.phone || '').trim(),
        altPhone: form.altPhone,
        cityOrExpat: form.cityOrExpat,
        type: form.type,
        status: form.status,
        temperature: form.temperature,
        financing: form.financing,
        tags: form.tags,
        nextActionDate: form.nextActionDate,
        nextActionNote: form.nextActionNote,
        followUp: form.nextActionNote,
        // The clients table, filters and reports read the top-level area / budget / property type first, so an edit
        // is written there too, not only inside details (it used to leave the old area showing in the table)
        area: form.area,
        budget: form.budget,
        propertyType: form.propertyType,
        // The owner's price is also saved where the sales pipeline reads the asking price
        ...(priceOf(form) > 0 ? { askingPrice: priceOf(form) } : {}),
        details: {
          budget: form.budget,
          expectedPrice: form.budget,
          area: form.area,
          propertyType: form.propertyType,
          size: form.size,
          floor: form.floor,
          rooms: form.rooms,
          downPayment: form.downPayment,
          monthlyInstallment: form.monthlyInstallment,
          purpose: form.purpose,
          reasonForBuying: form.purpose,
          ...(priceOf(form) > 0 ? { askingPrice: priceOf(form) } : {})
        }
      });
      // Only the boxes changed since the form was filled in: an open form does not put back what a colleague corrected
      // meanwhile, and a box left as it was (or filled in with a default) is not written
      const updated = {
        ...formChanges(toSave(formData), toSave(filled), lead),
        ...(formData.assignedTo !== filled.assignedTo ? assignmentUpdates(lead, formData.assignedTo, teamMembers) : {})
      };
      // A colleague changed one of these same boxes while the form was open: send the version it was opened on, and the
      // CRM asks before writing over theirs
      const latest = formOf(lead);
      const clash = Object.keys(filled).some((k) => !same(formData[k], filled[k]) && !same(latest[k], filled[k]) && !same(String(latest[k]), String(formData[k])));
      const saved = onUpdateLead ? await onUpdateLead(lead.id, updated, clash ? openedVersion : lead.version) : true;
      if (saved === false) return;
      setFilled(formData);
      setOpenedVersion((lead.version || 1) + 1);
      setIsEditing(false);
      toast(isAr ? 'اتحفظت بيانات العميل' : 'Client details saved', 'success');
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <CustomerOverviewTab
      AVAILABLE_TAGS={seller ? OWNER_TAGS : AVAILABLE_TAGS}
      isSeller={seller}
      formData={formData}
      handleSaveProfile={handleSaveProfile}
      handleToggleTag={handleToggleTag}
      isAr={isAr}
      isEditing={isEditing}
      lang={lang}
      lead={lead}
      setFormData={setFormData}
      setIsEditing={setIsEditing}
      userRole={userRole}
      people={teamMembers}
    />
  );
}
