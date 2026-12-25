import { useEffect, useMemo } from 'react';
import { Plus, Sparkles, Image as ImageIcon, Save, Upload, MapPin, Loader2 } from 'lucide-react';
import { PROPERTY_TYPES } from '../../data/propertiesData';
import { hasNoRooms, isLandType, isHouseType, categoryOfType, isAgriculturalType, specFieldsFor, formatFeddan, feddanParts, QIRAT_M2 } from '../../utils/propertyKinds';
import { toDayInput, addDays } from '../../utils/featuredSlots';
import PropertyExtrasEditor from './PropertyExtrasEditor';
import BuildingFieldsEditor from './BuildingFieldsEditor';
import HandoverFieldsEditor from './HandoverFieldsEditor';
import PaymentTermsEditor from './PaymentTermsEditor';
import { AVAILABILITY_OPTIONS, REVIEW_OPTIONS, reviewState } from '../../utils/listingBadges';
import { PRICING_MODE_OPTIONS, resolveReferencePrice } from '../../utils/pricingEvaluation';
import PhotoManager from './PhotoManager';
import ListingContactFields from './ListingContactFields';
import { FormStep, FormChecklist } from './PropertyFormSteps';
import { AMENITY_GROUPS, amenityCategory } from '../../utils/amenityCategories';
import './property-amenities.css';
import AreaOptions from '../common/AreaOptions';
import { useConfirm } from '../ui';
import { isPlanType, planPrice } from '../../utils/paymentTerms';
import DeskOptions from './DeskOptions';
import './PropertyFormModal.app.css';

export default function PropertyFormModal({
  areas,
  projects = [],
  teamMembers = [],
  badgePresets,
  editingPropertyId,
  form,
  contactLead = null,
  saving = false,
  canPublish = true,
  handleAddCustomAmenity,
  handleDragLeave,
  handleDragOver,
  handleDrop,
  handleFileUpload,
  handleRemoveCustomAmenity,
  handleRemoveImage,
  handleSetPrimaryImage,
  handleSubmit,
  handleUpdateCustomAmenity,
  isAr,
  isDraggingOver,
  isUploadingImages,
  setForm,
  setShowAddModal,
  setShowMapPicker,
  uploadProgressText,
  draftAvailable = null,
  onRestoreDraft,
  onDiscardDraft
}) {
  const confirm = useConfirm();
  const areaKnown = Boolean(form?.areaKey) && areas.some((a) => a.id === form.areaKey && a.id !== 'all');
  const hasDirtyContent = Boolean(
    (form?.title && String(form.title).trim()) ||
    (form?.title_ar && String(form.title_ar).trim()) ||
    form?.price ||
    (form?.images && form.images.length > 0) ||
    (form?.description && String(form.description).trim()) ||
    (form?.description_ar && String(form.description_ar).trim())
  );

  const autoRef = useMemo(() => {
    try {
      return resolveReferencePrice(form, areas);
    } catch {
      return null;
    }
  }, [form, areas]);

  // Auto-save draft debounced to localStorage whenever dirty content changes
  useEffect(() => {
    if (!form || !hasDirtyContent) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem('oneline_property_form_draft', JSON.stringify({
          form,
          editingPropertyId,
          savedAt: Date.now()
        }));
      } catch {
        // storage quota
      }
    }, 500);
    return () => clearTimeout(t);
  }, [form, hasDirtyContent, editingPropertyId]);

  // A title from what is already picked: «شقة 140م للبيع في سوهاج الجديدة»
  const TYPE_TITLE = { apartment: 'شقة', villa: 'فيلا', house: 'منزل', commercial: 'محل تجاري', retail: 'محل تجاري', office: 'مكتب إداري', clinic: 'عيادة', land: 'أرض', building: 'عمارة' };
  const areaRec = areas.find((a) => a.id === form?.areaKey);
  const suggestedTitle = TYPE_TITLE[form?.type] && Number(form?.size) > 0 && areaRec
    ? `${TYPE_TITLE[form.type]} ${Number(form.size)}م للبيع في ${areaRec.name_ar}`
    : '';
  // What the listing needs before it can go on the site, in the order of the steps
  const hasContact = Boolean(contactLead || form?.sourceLeadId || String(form?.contactPhone || '').trim());
  const checklist = [
    { key: 'type', label: isAr ? 'النوع' : 'Type', ok: Boolean(form?.type), target: 'pf-step-basics' },
    { key: 'area', label: isAr ? 'المنطقة' : 'Area', ok: areaKnown, target: 'pf-step-basics' },
    { key: 'title', label: isAr ? 'العنوان' : 'Title', ok: Boolean(String(form?.title_ar || '').trim()), target: 'pf-step-basics' },
    { key: 'size', label: isAr ? 'المساحة' : 'Size', ok: Number(form?.size) > 0, target: 'pf-step-basics' },
    { key: 'price', label: isAr ? 'السعر' : 'Price', ok: planPrice(form || {}) > 0, target: 'pf-step-payment' },
    { key: 'photos', label: isAr ? 'الصور' : 'Photos', ok: (form?.images || []).length > 0, target: 'pf-step-photos' },
    { key: 'description', label: isAr ? 'الوصف' : 'Description', ok: String(form?.description_ar || '').trim().length >= 20, target: 'pf-step-description' },
    { key: 'contact', label: isAr ? 'صاحب الوحدة' : 'Contact', ok: hasContact, target: 'pf-step-contact' }
  ];

  const handleSafeClose = async () => {
    if (hasDirtyContent) {
      const confirmClose = await confirm({ message: isAr
          ? 'لديك بيانات وصور عقار تم إدخالها، هل أنت متأكد من الإلغاء والخروج دون حفظ؟'
          : 'You have entered property details or photos. Are you sure you want to discard them?', tone: 'primary' });
      if (!confirmClose) return;
    }
    if (typeof window !== 'undefined') window.__oneline_is_editing_property = false;
    setShowAddModal(false);
  };

  return (
    <div className="track-modal-backdrop" onClick={handleSafeClose}>
      <div className="property-form-modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '780px' }}>
        <div className="modal-form-header">
          <h3>{editingPropertyId ? (isAr ? 'تعديل بيانات العقار ومستوى العرض' : 'Edit Property & Display Settings') : (isAr ? 'إضافة عقار جديد للمنصة' : 'Add New Property')}</h3>
          <button type="button" className="drawer-close-btn" onClick={handleSafeClose}>✕</button>
        </div>

        <form onSubmit={handleSubmit} className="property-cms-form">
          {/* Unsaved draft restoration alert */}
          {draftAvailable && (
            <div style={{
              background: 'rgba(217, 119, 6, 0.1)',
              border: '1px solid var(--crm-accent)',
              borderRadius: '8px',
              padding: '10px 14px',
              marginBottom: '16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: 'var(--crm-text-sm)', fontWeight: 600, color: 'var(--crm-ink)' }}>
                <span>💾 {isAr ? 'توجد مسودة عقار غير محفوظة تم استرجاعها تلقائياً:' : 'Unsaved property draft found:'}</span>
                <strong style={{ color: 'var(--crm-accent-text)' }}>{draftAvailable.form?.title_ar || draftAvailable.form?.type || (isAr ? 'عقار غير مسمى' : 'Unnamed listing')}</strong>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={onRestoreDraft}
                  style={{
                    background: 'var(--crm-accent)',
                    color: 'var(--crm-on-dark)',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '5px 12px',
                    fontSize: 'var(--crm-text-xs)',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  {isAr ? 'استعادة المسودة ↺' : 'Restore Draft'}
                </button>
                <button
                  type="button"
                  onClick={onDiscardDraft}
                  style={{
                    background: 'transparent',
                    color: 'var(--crm-muted)',
                    border: '1px solid rgba(0,0,0,0.2)',
                    borderRadius: '6px',
                    padding: '5px 10px',
                    fontSize: 'var(--crm-text-xs)',
                    cursor: 'pointer'
                  }}
                >
                  {isAr ? 'تجاهل ومسح' : 'Discard'}
                </button>
              </div>
            </div>
          )}

          {/* What's filled and what's missing: each chip jumps to its step */}
          <FormChecklist items={checklist} isAr={isAr} />

          <FormStep id="pf-step-basics" n={1} title={isAr ? 'البيانات الأساسية' : 'Basics'} hint={isAr ? 'النوع والمنطقة والعنوان والسعر والمساحة' : 'Type, area, title, price, size'}>
            {/* Standard Form Grid */}
            <div className="cms-form-grid">
              {/* Property Type */}
              <div className="form-group-item">
                <label>{isAr ? 'نوع العقار' : 'Property Type'}</label>
                <select
                  value={form.type}
                  onChange={(e) => {
                    const newType = e.target.value;
                    setForm({
                      ...form,
                      type: newType,
                      category: categoryOfType(newType),
                      bedrooms: hasNoRooms(newType) ? 0 : (form.bedrooms || 3),
                      bathrooms: isLandType(newType) ? 0 : form.bathrooms,
                      // A house has floors in all (not a floor it is on); a flat has its own floor and, if known, the building's
                      floor: isLandType(newType) || isHouseType(newType) || newType === 'building' ? 0 : form.floor,
                      totalFloors: isHouseType(newType) ? (Number(form.totalFloors) > 0 && form.type === 'villa' ? form.totalFloors : 2) : (newType === 'building' && Number(form.totalFloors) > 0 ? form.totalFloors : 0)
                    });
                  }}
                >
                  {PROPERTY_TYPES.filter(t => t.id !== 'all').map(t => (
                    <option key={t.id} value={t.id}>{isAr ? t.name_ar : t.name_en}</option>
                  ))}
                </select>
              </div>

              {/* Area Location */}
              <div className="form-group-item">
                <label>{isAr ? 'المنطقة في سوهاج' : 'Area'}</label>
                {/* No valid area yet: say so instead of showing the first area as if it were picked */}
                <select
                  value={areaKnown ? form.areaKey : ''}
                  onChange={(e) => setForm({ ...form, areaKey: e.target.value })}
                  aria-invalid={!areaKnown}
                >
                  {!areaKnown && (
                    <option value="" disabled>
                      {form.areaKey
                        ? (isAr ? 'المنطقة المحفوظة اتمسحت، اختار منطقة' : 'Saved area was removed, pick one')
                        : (isAr ? 'اختار المنطقة' : 'Pick an area')}
                    </option>
                  )}
                  {/* Main areas with their sub-areas grouped under them */}
                  <AreaOptions areas={areas} isAr={isAr} includeAll={false} />
                </select>
              </div>

              {/* Project (optional): the unit then shows on that project's page under "الوحدات المتاحة" */}
              {projects.some((p) => !p.isDemo) && (
                <div className="form-group-item">
                  <label>{isAr ? 'المشروع (اختياري)' : 'Project (optional)'}</label>
                  <select value={form.projectId || ''} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
                    <option value="">{isAr ? '— مش تبع مشروع —' : '— Not in a project —'}</option>
                    {projects.filter((p) => !p.isDemo).map((p) => (
                      <option key={p.id} value={p.id}>{isAr ? p.title_ar : (p.title_en || p.title_ar)}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Arabic Title */}
              <div className="form-group-item">
                <label className="pf-label-row">
                  <span>{isAr ? 'عنوان العقار (عربي) *' : 'Title (Arabic) *'}</span>
                  {suggestedTitle && suggestedTitle !== form.title_ar && (
                    <button type="button" className="pf-suggest" onClick={() => setForm({ ...form, title_ar: suggestedTitle })}>
                      {isAr ? `اقتراح: ${suggestedTitle}` : `Suggest: ${suggestedTitle}`}
                    </button>
                  )}
                </label>
                <input
                  type="text"
                  placeholder="مثال: شقة فاخرة للبيع بشرق سوهاج"
                  value={form.title_ar}
                  onChange={(e) => setForm({ ...form, title_ar: e.target.value })}
                  required
                />
              </div>

              {/* Exact Location Name & Map Pin Trigger */}
              <div className="form-group-item">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <label style={{ margin: 0 }}>{isAr ? 'الموقع التفصيلي / الشارع' : 'Street Location'}</label>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => setShowMapPicker(true)}
                    style={{ padding: '2px 8px', fontSize: 'var(--crm-text-xs)', color: 'var(--crm-accent-text)', borderColor: 'var(--crm-accent)' }}
                  >
                    {isAr ? 'تحديد دقيق على الخريطة' : 'Pin on Map'}
                  </button>
                </div>
                <input
                  type="text"
                  value={form.locationName_ar}
                  onChange={(e) => setForm({ ...form, locationName_ar: e.target.value })}
                  placeholder="مثال: شارع الجمهورية - أمام الجامعة"
                />
                {/* Only a spot picked on the map gets its own pin on the site; otherwise the listing joins its area's circle */}
                {form.locationExact && form.coordinates?.lat ? (
                  <span className="pf-loc-hint is-exact">
                    ✓ {isAr ? `الموقع متحدد بدقة على الخريطة (${form.coordinates.lat}, ${form.coordinates.lng})` : `Exact spot set (${form.coordinates.lat}, ${form.coordinates.lng})`}
                  </span>
                ) : (
                  <span className="pf-loc-hint">
                    {isAr ? 'اختياري: «تحديد دقيق على الخريطة» يدّي الوحدة دبوس خاص بيها على الخريطة.' : 'Optional: "Pin on Map" gives the listing its own pin.'}
                  </span>
                )}
              </div>

              {/* Price */}
              <div className="form-group-item">
                {/* A plan (installments / resale) works out its total from the installments: the cash price is optional */}
                <label>{isPlanType(form.paymentType)
                  ? (isAr ? 'سعر الكاش (ج.م) — اختياري' : 'Cash price (EGP), optional')
                  : (isAr ? 'السعر الإجمالي (ج.م) *' : 'Total Price (EGP) *')}</label>
                <input
                  type="number"
                  value={form.price || ''}
                  placeholder={isPlanType(form.paymentType) ? (isAr ? 'لو البايع يقبل كاش كامل' : 'If the seller takes full cash') : ''}
                  onChange={(e) => setForm({ ...form, price: parseInt(e.target.value) || 0 })}
                  required={!isPlanType(form.paymentType)}
                />
              </div>

              {/* Area Size */}
              <div className="form-group-item">
                <label>{isAr ? 'المساحة بالمتر المربع (م²) *' : 'Size (Sqm) *'}</label>
                <input
                  type="number"
                  value={form.size}
                  onChange={(e) => setForm({ ...form, size: parseInt(e.target.value) || 0 })}
                  required
                />
                {isAgriculturalType(form.type) && Number(form.size) > 0 && (
                  <small className="pf-size-hint">= {formatFeddan(form.size, isAr)}</small>
                )}
              </div>

              {/* Farmland is priced and sold by feddan: typing feddan + qirat fills the m² above */}
              {isAgriculturalType(form.type) && (
                <div className="form-group-item">
                  <label>{isAr ? 'أو اكتب المساحة بالفدان والقيراط' : 'Or enter feddan + qirat'}</label>
                  <div className="pf-feddan">
                    <input
                      type="number"
                      min="0"
                      aria-label={isAr ? 'فدان' : 'Feddan'}
                      placeholder={isAr ? 'فدان' : 'Feddan'}
                      value={feddanParts(form.size).feddan || ''}
                      onChange={(e) => setForm({ ...form, size: Math.round(((parseInt(e.target.value) || 0) * 24 + feddanParts(form.size).qirat) * QIRAT_M2) })}
                    />
                    <input
                      type="number"
                      min="0"
                      max="23"
                      aria-label={isAr ? 'قيراط' : 'Qirat'}
                      placeholder={isAr ? 'قيراط' : 'Qirat'}
                      value={feddanParts(form.size).qirat || ''}
                      onChange={(e) => setForm({ ...form, size: Math.round((feddanParts(form.size).feddan * 24 + Math.min(23, parseInt(e.target.value) || 0)) * QIRAT_M2) })}
                    />
                  </div>
                </div>
              )}

              {/* Differentiated Specs based on Property Type */}
              {specFieldsFor(form.type).length > 0 ? (
                <>
                  {specFieldsFor(form.type).map((f) => (
                    <div className="form-group-item" key={f.key}>
                      <label>{isAr ? f.ar : f.en}</label>
                      <input
                        type="text"
                        placeholder={isAr ? f.hint_ar : f.hint_en}
                        value={form[f.key] || ''}
                        onChange={(e) => setForm({ ...form, [f.key]: e.target.value, bedrooms: 0 })}
                      />
                    </div>
                  ))}
                  {isLandType(form.type) && (
                    <div className="form-group-item">
                      <label>{isAr ? 'الواجهة وعرض الطريق' : 'Frontage & road width'}</label>
                      <input
                        type="text"
                        placeholder={isAr ? 'مثال: واجهة 50م على طريق 12م' : 'e.g. 50m on a 12m road'}
                        value={form.frontage || ''}
                        onChange={(e) => setForm({ ...form, frontage: e.target.value, bedrooms: 0, bathrooms: 0, floor: 0 })}
                      />
                    </div>
                  )}
                </>
              ) : form.type === 'commercial' ? (
                <>
                  <div className="form-group-item">
                    <label>{isAr ? 'عرض الواجهة التجارية' : 'Commercial Frontage'}</label>
                    <input
                      type="text"
                      placeholder={isAr ? 'مثال: 8م واجهة مباشرة على الشارع' : 'e.g. 8m direct frontage'}
                      value={form.frontage || ''}
                      onChange={(e) => setForm({ ...form, frontage: e.target.value, bedrooms: 0 })}
                    />
                  </div>
                  <div className="form-group-item">
                    <label>{isAr ? 'طبيعة النشاط والترخيص' : 'Commercial Activity'}</label>
                    <input
                      type="text"
                      placeholder={isAr ? 'محل تجاري واجهة مباشرة - ترخيص تجاري' : 'Prime Retail Frontage'}
                      value={form.commercialType_ar || ''}
                      onChange={(e) => setForm({ ...form, commercialType_ar: e.target.value, bedrooms: 0 })}
                    />
                  </div>
                  <div className="form-group-item">
                    <label>{isAr ? 'رقم الدور' : 'Floor'}</label>
                    <input
                      type="number"
                      value={form.floor}
                      onChange={(e) => setForm({ ...form, floor: parseInt(e.target.value) || 0, bedrooms: 0 })}
                    />
                  </div>
                  <div style={{
                    gridColumn: '1 / -1',
                    padding: '8px 12px',
                    background: 'rgba(217, 119, 6, 0.08)',
                    borderRadius: '8px',
                    border: '1px solid rgba(217, 119, 6, 0.22)',
                    fontSize: 'var(--crm-text-sm)',
                    color: 'var(--crm-accent-text)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}>
                    <span>{isAr ? 'وحدة تجارية: مساحة نشاط مفتوحة (تم إيقاف عدد غرف النوم تلقائياً = 0).' : 'Commercial Unit: Open retail space (Bedrooms locked to 0).'}</span>
                  </div>
                </>
              ) : form.type === 'land' ? (
                <>
                  <div className="form-group-item">
                    <label>{isAr ? 'واجهة الأرض وعرض الشارع' : 'Frontage & Street Width'}</label>
                    <input
                      type="text"
                      placeholder={isAr ? 'مثال: واجهة 20م على شارع رئيسي' : 'e.g. 20m frontage'}
                      value={form.frontage || ''}
                      onChange={(e) => setForm({ ...form, frontage: e.target.value, bedrooms: 0, bathrooms: 0, floor: 0 })}
                    />
                  </div>
                  <div className="form-group-item">
                    <label>{isAr ? 'ترخيص وتصنيف الأرض' : 'Land Classification'}</label>
                    <input
                      type="text"
                      placeholder={isAr ? 'أرض مباني سكنية / تجارية مرخصة' : 'Licensed land plot'}
                      value={form.landType_ar || ''}
                      onChange={(e) => setForm({ ...form, landType_ar: e.target.value, bedrooms: 0, bathrooms: 0, floor: 0 })}
                    />
                  </div>
                  <div style={{
                    gridColumn: '1 / -1',
                    padding: '8px 12px',
                    background: 'rgba(56, 189, 248, 0.08)',
                    borderRadius: '8px',
                    border: '1px solid rgba(56, 189, 248, 0.22)',
                    fontSize: 'var(--crm-text-sm)',
                    color: 'var(--crm-info)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}>
                    <span>{isAr ? 'أرض فضاء: بدون غرف أو حمامات أو طوابق (تم الضبط تلقائياً إلى 0).' : 'Vacant Land: No bedrooms, bathrooms or floors (Locked to 0).'}</span>
                  </div>
                </>
              ) : form.type === 'office' ? (
                <>
                  <div className="form-group-item">
                    <label>{isAr ? 'عدد التقسيمات / المكاتب' : 'Office Rooms / Divisions'}</label>
                    <input
                      type="number"
                      value={form.divisionCount ?? 2}
                      onChange={(e) => setForm({ ...form, divisionCount: parseInt(e.target.value) || 0, bedrooms: 0 })}
                    />
                  </div>
                  <div className="form-group-item">
                    <label>{isAr ? 'عدد دورات المياه' : 'Restrooms'}</label>
                    <input
                      type="number"
                      value={form.bathrooms}
                      onChange={(e) => setForm({ ...form, bathrooms: parseInt(e.target.value) || 0, bedrooms: 0 })}
                    />
                  </div>
                  <div className="form-group-item">
                    <label>{isAr ? 'رقم الدور' : 'Floor'}</label>
                    <input
                      type="number"
                      value={form.floor}
                      onChange={(e) => setForm({ ...form, floor: parseInt(e.target.value) || 0, bedrooms: 0 })}
                    />
                  </div>
                  <div style={{
                    gridColumn: '1 / -1',
                    padding: '8px 12px',
                    background: 'rgba(16, 185, 129, 0.08)',
                    borderRadius: '8px',
                    border: '1px solid rgba(16, 185, 129, 0.22)',
                    fontSize: 'var(--crm-text-sm)',
                    color: 'var(--crm-positive)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}>
                    <span>{isAr ? 'مقر إداري / عيادة: تقسيمات مكاتب مرخصة (غرف النوم السكنية = 0).' : 'Office / Clinic: Administrative partitions (Residential bedrooms = 0).'}</span>
                  </div>
                </>
              ) : form.type === 'building' ? (
                <>
                  <div className="form-group-item">
                    <label>{isAr ? 'عدد الأدوار الإجمالي' : 'Total Floors'}</label>
                    <input
                      type="number"
                      value={form.totalFloors || 0}
                      onChange={(e) => setForm({ ...form, totalFloors: parseInt(e.target.value) || 0, floor: 0 })}
                    />
                  </div>
                  <div className="form-group-item">
                    <label>{isAr ? 'عدد الشقق السكنية' : 'Residential Apartments'}</label>
                    <input
                      type="number"
                      value={form.residentialUnitsCount || 0}
                      onChange={(e) => setForm({ ...form, residentialUnitsCount: parseInt(e.target.value) || 0 })}
                    />
                  </div>
                  <div className="form-group-item">
                    <label>{isAr ? 'عدد المحلات التجارية' : 'Commercial Shops'}</label>
                    <input
                      type="number"
                      value={form.commercialUnitsCount || 0}
                      onChange={(e) => setForm({ ...form, commercialUnitsCount: parseInt(e.target.value) || 0 })}
                    />
                  </div>
                  <div className="form-group-item">
                    <label>{isAr ? 'واجهة العقار (متر)' : 'Frontage (Meters)'}</label>
                    <input
                      type="text"
                      placeholder={isAr ? 'مثال: واجهة 12م بحرية' : 'e.g. 12m North-facing'}
                      value={form.frontage || ''}
                      onChange={(e) => setForm({ ...form, frontage: e.target.value })}
                    />
                  </div>
                  <div style={{
                    gridColumn: '1 / -1',
                    padding: '8px 12px',
                    background: 'rgba(11, 78, 162, 0.08)',
                    borderRadius: '8px',
                    border: '1px solid rgba(11, 78, 162, 0.22)',
                    fontSize: 'var(--crm-text-sm)',
                    color: 'var(--crm-info)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}>
                    <span>{isAr ? 'عقار كامل (سكني + تجاري): لن يتم حساب متوسط سعر المتر السكني البسيط تلقائياً لتجنب تشويه التقييم، وسيتم عرض تفصيل الوحدات للعملاء.' : 'Full Building (Mixed-Use): Flat price/sqm calculation is disabled to protect fair valuation.'}</span>
                  </div>
                </>
              ) : isHouseType(form.type) ? (
                /* A house or villa: rooms and bathrooms, and how many floors it has (it is not «on» a floor) */
                <div className="pf-rooms-row">
                  <div className="form-group-item">
                    <label>{isAr ? 'غرف النوم' : 'Bedrooms'}</label>
                    <input type="number" value={form.bedrooms} onChange={(e) => setForm({ ...form, bedrooms: parseInt(e.target.value) || 0 })} />
                  </div>
                  <div className="form-group-item">
                    <label>{isAr ? 'الحمامات' : 'Bathrooms'}</label>
                    <input type="number" value={form.bathrooms} onChange={(e) => setForm({ ...form, bathrooms: parseInt(e.target.value) || 0 })} />
                  </div>
                  <div className="form-group-item">
                    <label>{isAr ? 'عدد الأدوار' : 'Number of floors'}</label>
                    <input
                      type="number"
                      min="1"
                      value={form.totalFloors || ''}
                      placeholder="2"
                      onChange={(e) => setForm({ ...form, totalFloors: parseInt(e.target.value) || 0, floor: 0 })}
                    />
                  </div>
                </div>
              ) : (
                <div className="pf-rooms-row">
                  <div className="form-group-item">
                    <label>{isAr ? 'غرف النوم' : 'Bedrooms'}</label>
                    <input
                      type="number"
                      value={form.bedrooms}
                      onChange={(e) => setForm({ ...form, bedrooms: parseInt(e.target.value) || 0 })}
                    />
                  </div>

                  <div className="form-group-item">
                    <label>{isAr ? 'الحمامات' : 'Bathrooms'}</label>
                    <input
                      type="number"
                      value={form.bathrooms}
                      onChange={(e) => setForm({ ...form, bathrooms: parseInt(e.target.value) || 0 })}
                    />
                  </div>

                  <div className="form-group-item">
                    <label>{isAr ? 'الدور (0 = أرضي)' : 'Floor (0 = ground)'}</label>
                    <input
                      type="number"
                      value={form.floor}
                      onChange={(e) => setForm({ ...form, floor: parseInt(e.target.value) || 0 })}
                    />
                  </div>
                  <div className="form-group-item">
                    <label>{isAr ? 'عدد أدوار العمارة (اختياري)' : 'Floors in the building (optional)'}</label>
                    <input
                      type="number"
                      min="0"
                      value={form.totalFloors || ''}
                      placeholder="5"
                      onChange={(e) => setForm({ ...form, totalFloors: parseInt(e.target.value) || 0 })}
                    />
                  </div>
                </div>
              )}
            </div>
          </FormStep>

          <FormStep id="pf-step-payment" n={2} title={isAr ? 'طريقة السداد' : 'Payment'}>
            <PaymentTermsEditor form={form} setForm={setForm} isAr={isAr} />
          </FormStep>

          <FormStep id="pf-step-photos" n={3} title={isAr ? 'الصور' : 'Photos'} hint={isAr ? 'أول صورة هي الغلاف' : 'The first photo is the cover'}>
            {/* Photo Upload Section */}
            <div className="cms-image-uploader-box">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                <label className="uploader-title" style={{ margin: 0 }}>
                  <ImageIcon size={18} />
                  <span>{isAr ? 'صور العقار (رفع من الموبايل أو الكمبيوتر)' : 'Property Photos (Direct Device Upload)'}</span>
                </label>
                <span style={{ fontSize: 'var(--crm-text-sm)', color: 'var(--crm-muted)' }}>
                  {form.images.length} {isAr ? 'صور مرفوعة' : 'photos'}
                </span>
              </div>

              <div 
                className={`uploader-dropzone ${isDraggingOver ? 'dropzone-active' : ''}`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                style={{
                  border: isDraggingOver ? '2px dashed var(--crm-accent)' : '2px dashed var(--border-light)',
                  background: isDraggingOver ? 'rgba(217, 119, 6, 0.08)' : 'var(--bg-slate)',
                  transition: 'all 0.2s ease'
                }}
              >
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  id="property-images-file-input"
                  onChange={handleFileUpload}
                  className="hidden-file-input"
                  disabled={isUploadingImages}
                />
                <label htmlFor="property-images-file-input" className="dropzone-label" style={{ cursor: isUploadingImages ? 'wait' : 'pointer' }}>
                  {isUploadingImages ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', padding: '12px 0' }}>
                      <Loader2 size={30} className="spin-animation" style={{ color: 'var(--crm-accent-text)' }} />
                      <span style={{ fontWeight: 'bold', color: 'var(--crm-accent-text)' }}>{uploadProgressText}</span>
                    </div>
                  ) : (
                    <>
                      <Upload size={26} className="text-primary" />
                      <span>{isAr ? 'دوس هنا واختار الصور (أو اسحبها هنا من الكمبيوتر)' : 'Tap to pick photos (or drag them here)'}</span>
                      <small>{isAr ? 'تقدر تختار كذا صورة مرة واحدة • بتتصغّر لوحدها قبل الرفع' : 'Pick several at once • shrunk automatically before upload'}</small>
                    </>
                  )}
                </label>
              </div>

              {/* Numbered tiles to drag or nudge into order, a full-size viewer and a preview of the unit page */}
              <PhotoManager
                images={form.images}
                setImages={(images) => setForm((f) => ({ ...f, images }))}
                onMakeCover={handleSetPrimaryImage}
                onRemove={handleRemoveImage}
                isAr={isAr}
              />
            </div>
          </FormStep>

          <FormStep id="pf-step-description" n={4} title={isAr ? 'الوصف' : 'Description'}>
            {/* Description */}
            <div className="form-group-item" style={{ marginTop: '12px' }}>
              <label>{isAr ? 'وصف العقار والمميزات' : 'Description'}</label>
              <textarea
                rows="5"
                value={form.description_ar}
                onChange={(e) => setForm({ ...form, description_ar: e.target.value })}
                className="form-input"
                style={{ width: '100%', resize: 'vertical' }}
                placeholder="اكتب وصفاً مفصلاً عن العقار والتشطيب والمرافق..."
              />
            </div>
          </FormStep>

          <FormStep id="pf-step-contact" n={5} title={isAr ? 'صاحب الوحدة' : 'Who offers it'}>
            <ListingContactFields
              form={form}
              setForm={setForm}
              contactLead={contactLead}
              required={!editingPropertyId && !contactLead && !form.sourceLeadId}
              isAr={isAr}
            />
            {/* Saved in property_private (staff only): never on the listing, so never on the site */}
            <div className="form-group-item">
              <label htmlFor="pf-private-notes">{isAr ? 'ملاحظات داخلية للفريق (مش بتظهر على الموقع)' : 'Internal notes (never shown on the site)'}</label>
              <textarea
                id="pf-private-notes"
                rows="3"
                maxLength={3000}
                value={form.privateNotes ?? ''}
                onChange={(e) => setForm({ ...form, privateNotes: e.target.value })}
                className="form-input"
                style={{ width: '100%', resize: 'vertical' }}
                placeholder={isAr ? 'مثال: المالك بيقبل أقل بـ ٥٪، المفتاح مع البواب، متاح للمعاينة بعد ٥ مساءً' : 'e.g. owner takes 5% less, keys with the doorman, viewing after 5 pm'}
              />
              <small style={{ color: 'var(--ui-text-3)' }}>{isAr ? 'الفريق بس هو اللي بيشوفها.' : 'Only the team sees this.'}</small>
            </div>
            {/* Saved in property_private too: any اهتمام بالوحدة دي يتوجه له أوتوماتيك، من غير توزيع عادي */}
            {form.privateNotes !== null && (
              <div className="form-group-item">
                <label htmlFor="pf-assigned-agent">{isAr ? 'الموظف المسؤول عن الوحدة (اختياري)' : 'Responsible agent for this unit (optional)'}</label>
                <select
                  id="pf-assigned-agent"
                  className="form-input"
                  value={form.assignedAgent || ''}
                  onChange={(e) => setForm({ ...form, assignedAgent: e.target.value })}
                >
                  <option value="">{isAr ? '— بدون توجيه خاص —' : '— no special routing —'}</option>
                  {/* Full team + desk list: who may edit this listing is already gated upstream (canEditListings/readOnly), not by the lead-queue role restrictions DeskOptions normally applies */}
                  <DeskOptions role="super_admin" current={form.assignedAgent || ''} lang={isAr ? 'ar' : 'en'} includeUnassigned={false} people={teamMembers} />
                </select>
                <small style={{ color: 'var(--ui-text-3)' }}>{isAr ? 'أي استفسار عن الوحدة دي يتوجه له مباشرة، من غير التوزيع الأوتوماتيكي العادي.' : 'Any interest in this unit routes straight to them, bypassing normal auto-routing.'}</small>
              </div>
            )}
            {/* The exclusivity terms: saved in property_private too (the end date is not for the site) */}
            {form.privateNotes !== null && (
              <div className="crm-ex-fields">
                <label htmlFor="pf-exclusive">
                  <input id="pf-exclusive" type="checkbox" checked={Boolean(form.exclusive)} onChange={(e) => setForm({ ...form, exclusive: e.target.checked })} />
                  {isAr ? 'عقار حصري لـ 1Line (اتفاق حصري مع المالك)' : 'Exclusive to 1Line (agreement with the owner)'}
                </label>
                {form.exclusive && (
                  <div className="crm-ex-dates">
                    <label htmlFor="pf-ex-from">{isAr ? 'من' : 'From'}
                      <input id="pf-ex-from" type="date" className="form-input" value={form.exclusiveFrom || ''} onChange={(e) => setForm({ ...form, exclusiveFrom: e.target.value })} />
                    </label>
                    <label htmlFor="pf-ex-until">{isAr ? 'لحد (تاريخ انتهاء الاتفاق)' : 'Until (agreement ends)'}
                      <input id="pf-ex-until" type="date" className="form-input" value={form.exclusiveUntil || ''} onChange={(e) => setForm({ ...form, exclusiveUntil: e.target.value })} />
                    </label>
                  </div>
                )}
                <small style={{ color: 'var(--ui-text-3)' }}>{isAr ? 'تاريخ الانتهاء ما بيظهرش على الموقع. هتتنبه قبل ما ينتهي بأسبوعين علشان تجدد.' : 'The end date is never shown on the site. You are reminded two weeks before it ends.'}</small>
              </div>
            )}
          </FormStep>

          <FormStep id="pf-step-more" n={6} title={isAr ? 'تفاصيل إضافية (اختياري)' : 'More details (optional)'} hint={isAr ? 'الاستلام، المبنى، التكاليف، الخدمات القريبة' : 'Handover, building, costs, nearby'} collapsible>
            {/* English title: only for the English version of the site, so it lives with the optional details */}
            <div className="form-group-item">
              <label>{isAr ? 'عنوان العقار بالإنجليزي' : 'Title (English)'}</label>
              <input
                type="text"
                placeholder="e.g. Apartment for sale in East Sohag"
                value={form.title_en}
                onChange={(e) => setForm({ ...form, title_en: e.target.value })}
              />
            </div>
            <HandoverFieldsEditor form={form} setForm={setForm} isAr={isAr} />
            <BuildingFieldsEditor form={form} setForm={setForm} isAr={isAr} />

            {/* Transparent costs, family hub tag and commercial/medical indicators (all optional) */}
            <PropertyExtrasEditor form={form} setForm={setForm} isAr={isAr} />
            {/* 🎯 Custom District Benchmark & Nearby Landmarks Control */}
            <div style={{
              background: 'rgba(2, 132, 199, 0.05)',
              border: '1px solid rgba(2, 132, 199, 0.25)',
              borderRadius: 'var(--radius-md)',
              padding: '16px',
              marginTop: '16px',
              marginBottom: '16px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h4 style={{ fontSize: 'var(--crm-text-base)', color: 'var(--crm-info)', display: 'flex', alignItems: 'center', gap: '6px', margin: 0 }}>
                  <MapPin size={16} />
                  {isAr ? 'المعالم والخدمات الحيوية وسعر المتر المقارن (ذكاء السوق)' : 'Market Intelligence & Custom Amenities'}
                </h4>
                <button
                  type="button"
                  onClick={handleAddCustomAmenity}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    background: 'rgba(56, 189, 248, 0.15)',
                    color: 'var(--crm-info)',
                    border: '1px solid rgba(56, 189, 248, 0.3)',
                    padding: '4px 10px',
                    borderRadius: '6px',
                    fontSize: 'var(--crm-text-xs)',
                    cursor: 'pointer',
                    fontWeight: 'bold'
                  }}
                >
                  <Plus size={14} />
                  <span>{isAr ? 'إضافة مَعلَم قريب خاص' : 'Add Landmark'}</span>
                </button>
              </div>

              {/* Custom Benchmark Price Override */}
              <div className="form-group-item" style={{ marginBottom: '12px' }}>
                <label style={{ fontSize: 'var(--crm-text-sm)', color: 'var(--crm-muted)' }}>
                  {isAr ? 'تخصيص متوسط سعر المتر المقارن لهذا العقار (ج.م/م² - اختياري)' : 'Custom Benchmark Price/m² (Optional Override)'}
                </label>
                <input
                  type="number"
                  min="1000"
                  step="500"
                  placeholder={isAr ? 'اتركه فارغاً لاستخدام متوسط الحي التلقائي' : 'Leave blank to use district auto benchmark'}
                  value={form.customBenchmarkPrice || ''}
                  onChange={(e) => setForm({ ...form, customBenchmarkPrice: e.target.value ? parseInt(e.target.value) : '' })}
                  style={{
                    background: 'rgba(0, 0, 0, 0.4)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    color: 'var(--crm-on-dark)',
                    fontSize: 'var(--crm-text-base)'
                  }}
                />
                {autoRef?.ppm > 0 && !form.customBenchmarkPrice && (
                  <div style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-accent)', marginTop: '6px', lineHeight: 1.4, padding: '4px 8px', background: 'rgba(212, 175, 55, 0.1)', borderRadius: '6px' }}>
                    {isAr
                      ? `💡 السعر المرجعي المحسوب تلقائياً لهذه الوحدة: ${autoRef.ppm.toLocaleString('en-US')} ج.م/م² (${autoRef.isAdjusted ? `معدل +${autoRef.totalPercent}% حسب التشطيب والدور والإطلالة والخدمات` : 'متوسط أساسي للمنطقة'})`
                      : `💡 Dynamic benchmark for this unit: ${autoRef.ppm.toLocaleString('en-US')} EGP/m² (${autoRef.isAdjusted ? `+${autoRef.totalPercent}% spec-adjusted` : 'district base'})`}
                  </div>
                )}
              </div>

              {/* Custom Amenities List */}
              {form.nearbyAmenities && form.nearbyAmenities.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {form.nearbyAmenities.map((am, idx) => (
                    <div key={idx} className="pam-row">
                      <input
                        type="text"
                        placeholder={isAr ? 'اسم المعلم (مثال: مدرسة اللغات)' : 'Landmark name'}
                        value={am.name_ar || ''}
                        onChange={(e) => handleUpdateCustomAmenity(idx, 'name_ar', e.target.value)}
                      />
                      <select
                        value={amenityCategory(am.category || 'education').id}
                        onChange={(e) => handleUpdateCustomAmenity(idx, 'category', e.target.value)}
                        aria-label={isAr ? 'نوع المعلم' : 'Landmark type'}
                      >
                        {AMENITY_GROUPS.map((g) => (
                          <optgroup key={g.en} label={isAr ? g.ar : g.en}>
                            {g.ids.map((id) => {
                              const c = amenityCategory(id);
                              return <option key={id} value={id}>{isAr ? c.ar : c.en}</option>;
                            })}
                          </optgroup>
                        ))}
                      </select>
                      <input
                        type="text"
                        placeholder={isAr ? 'المسافة (مثال: 300 متر)' : 'Distance (e.g. 300m)'}
                        value={am.distance || ''}
                        onChange={(e) => handleUpdateCustomAmenity(idx, 'distance', e.target.value)}
                      />
                      <button
                        type="button"
                        className="pam-del"
                        onClick={() => handleRemoveCustomAmenity(idx)}
                        aria-label={isAr ? 'احذف المعلم' : 'Remove landmark'}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 'var(--crm-text-xs)', color: 'var(--crm-faint)' }}>
                  {isAr ? 'يتم حالياً عرض المعالم الحيوية الافتراضية للحي تلقائياً. يمكنك إضافة معالم مخصصة للعقار بالنقر على الزر أعلاه.' : 'Default district amenities are automatically displayed. Click above to add custom landmarks.'}
                </p>
              )}
            </div>
          </FormStep>

          <FormStep id="pf-step-display" n={7} title={isAr ? 'الظهور على الموقع' : 'On the site'} hint={isAr ? 'حالة النشر والشارات والتمييز في الرئيسية' : 'Status, badges, homepage'} collapsible>
            {/* 🎛️ Display Status, Featured & Priority Controls */}
            <div style={{ 
              background: 'rgba(255, 179, 0, 0.05)', 
              border: '1px solid var(--crm-accent)', 
              borderRadius: 'var(--radius-md)', 
              padding: '16px', 
              marginBottom: '20px' 
            }}>
              <h4 style={{ fontSize: 'var(--crm-text-base)', marginBottom: '12px', color: 'var(--crm-accent-text)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Sparkles size={16} />
                {isAr ? 'إعدادات العرض والأولوية والتسويق' : 'Display Priority & Marketing Settings'}
              </h4>

              <div className="cms-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                {/* Status Dropdown */}
                <div className="form-group-item">
                  <label>{isAr ? 'حالة النشر والعرض *' : 'Publishing Status *'}</label>
                  <select
                    value={form.status || 'published'}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    style={{ fontWeight: 'bold' }}
                  >
                    <option value="published">{isAr ? 'منشور ونشط على الموقع' : 'Published Live'}</option>
                    <option value="hidden">{isAr ? 'مخفي مؤقتاً (مسودة)' : 'Hidden / Draft'}</option>
                    <option value="under_negotiation">{isAr ? 'تحت التفاوض / حجز مبدئي' : 'Under Negotiation'}</option>
                    <option value="sold">{isAr ? 'تم البيع بنجاح' : 'Sold'}</option>
                  </select>
                </div>

                {/* Badges visitors see on the card and unit page (utils/listingBadges.js) */}
                <div className="form-group-item">
                  <label htmlFor="pf-availability-badge">{isAr ? 'شارة الحالة على الموقع' : 'Availability badge'}</label>
                  <select
                    id="pf-availability-badge"
                    value={form.availabilityBadge || 'auto'}
                    onChange={(e) => setForm({ ...form, availabilityBadge: e.target.value })}
                  >
                    {AVAILABILITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{isAr ? o.ar : o.en}</option>)}
                  </select>
                </div>

                <div className="form-group-item">
                  <label htmlFor="pf-review-badge">{isAr ? 'شارة المراجعة' : 'Review badge'}</label>
                  <select
                    id="pf-review-badge"
                    value={reviewState(form)}
                    onChange={(e) => setForm({ ...form, reviewBadge: e.target.value })}
                  >
                    {REVIEW_OPTIONS.map((o) => <option key={o.value} value={o.value}>{isAr ? o.ar : o.en}</option>)}
                  </select>
                </div>

                {/* Pricing Evaluation Strategy (1Line Market Verified vs Owner-Priced) */}
                <div className="form-group-item">
                  <label htmlFor="pf-pricing-mode">{isAr ? 'تقييم السعر الاستشاري' : 'Pricing Evaluation'}</label>
                  <select
                    id="pf-pricing-mode"
                    value={form.pricingMode || 'auto'}
                    onChange={(e) => setForm({ ...form, pricingMode: e.target.value })}
                  >
                    {PRICING_MODE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{isAr ? o.ar : o.en}</option>)}
                  </select>
                </div>

                {form.pricingMode === 'owner_priced' && (
                  <div className="form-group-item" style={{ gridColumn: '1 / -1' }}>
                    <label htmlFor="pf-owner-price-note">{isAr ? 'توضيح إضافي للمشتري حول تسعير المالك (اختياري)' : 'Optional note for buyers on owner pricing'}</label>
                    <input
                      id="pf-owner-price-note"
                      type="text"
                      maxLength={220}
                      placeholder={isAr ? 'اتركه فارغاً لاستخدام ملاحظة الشفافية القياسية من 1Line' : 'Leave blank to use standard 1Line transparency note'}
                      value={form.ownerPriceNote_ar || ''}
                      onChange={(e) => setForm({ ...form, ownerPriceNote_ar: e.target.value })}
                    />
                  </div>
                )}

                {/* Badge Preset Dropdown */}
                <div className="form-group-item">
                  <label>{isAr ? 'شارة الترويج' : 'Marketing Badge'}</label>
                  <select
                    value={form.badge_ar || ''}
                    onChange={(e) => {
                      const preset = badgePresets.find(p => p.ar === e.target.value);
                      setForm({
                        ...form,
                        badge_ar: e.target.value,
                        badge_en: preset ? preset.en : e.target.value
                      });
                    }}
                  >
                    <option value="">{isAr ? 'بدون شارة' : 'No Badge'}</option>
                    {badgePresets.map((b, i) => (
                      <option key={i} value={b.ar}>{isAr ? b.ar : b.en}</option>
                    ))}
                  </select>
                </div>

                {/* Featured Toggle */}
                <div className="form-group-item" style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '22px' }}>
                  <input
                    type="checkbox"
                    id="featured-checkbox"
                    checked={form.featured || false}
                    onChange={(e) => setForm({
                      ...form,
                      featured: e.target.checked,
                      // default period when switching on: today → +30 days
                      featuredFrom: e.target.checked ? (form.featuredFrom || toDayInput(Date.now())) : form.featuredFrom,
                      featuredUntil: e.target.checked && !form.featuredFrom ? addDays(29) : form.featuredUntil
                    })}
                    style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                  />
                  <label htmlFor="featured-checkbox" style={{ cursor: 'pointer', margin: 0, fontWeight: 'bold' }}>
                    {isAr ? 'تمييز في الصفحة الرئيسية' : 'Featured on Homepage'}
                  </label>
                </div>
                {form.featured && (
                  <>
                    <div className="form-group-item">
                      <label htmlFor="featured-from">{isAr ? 'التمييز من يوم' : 'Featured from'}</label>
                      <input id="featured-from" type="date" value={form.featuredFrom || ''} onChange={(e) => setForm({ ...form, featuredFrom: e.target.value })} />
                    </div>
                    <div className="form-group-item">
                      <label htmlFor="featured-until">{isAr ? 'حتى يوم (فارغ = بدون نهاية)' : 'Until (empty = open-ended)'}</label>
                      <input id="featured-until" type="date" value={form.featuredUntil || ''} min={form.featuredFrom || undefined} onChange={(e) => setForm({ ...form, featuredUntil: e.target.value || null })} />
                    </div>
                  </>
                )}
              </div>
            </div>
          </FormStep>

          <div className="cms-modal-actions pf-sticky-actions" style={{ marginTop: '20px' }}>
            <button type="button" className="btn btn-outline" onClick={() => setShowAddModal(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <Loader2 size={16} className="spin-animation" /> : <Save size={16} />}
              <span>{editingPropertyId ? (isAr ? 'حفظ التعديلات' : 'Save Changes') : (form?.status || 'published') !== 'published' ? (isAr ? 'حفظ كمسودة مخفية' : 'Save hidden draft') : canPublish ? (isAr ? 'نشر العقار فوراً' : 'Publish Property') : (isAr ? 'ابعته للموافقة' : 'Send for approval')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>

  );
}
