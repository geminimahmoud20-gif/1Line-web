/** The lead payload for «سجّل طلبك» on a zero-results search: a visitor whose filters matched nothing,
 *  captured with whatever search context is available so it still counts toward «عجز المناطق». */
export function buildZeroResultsDemandLead({ phone, note, searchContext, isAr = true }) {
  const type = searchContext?.type && searchContext.type !== 'all' ? searchContext.type : undefined;
  const area = searchContext?.area && searchContext.area !== 'all' ? searchContext.area : undefined;
  const bedrooms = searchContext?.bedrooms && searchContext.bedrooms !== 'all' ? searchContext.bedrooms : undefined;
  const paymentPlan = searchContext?.paymentPlan && searchContext.paymentPlan !== 'all' ? searchContext.paymentPlan : undefined;
  return {
    name: isAr ? 'عميل طلب عقاري مخصص (بدون نتائج)' : 'Custom request (no results)',
    phone,
    whatsapp: phone,
    type: 'custom_demand',
    source: isAr ? 'طلب عقاري مخصص (بدون نتائج بحث)' : 'Custom demand (zero results)',
    propertyType: type,
    area,
    details: {
      minPrice: searchContext?.minPrice || undefined,
      maxPrice: searchContext?.maxPrice || undefined,
      bedrooms,
      paymentPlan,
      note: note || undefined
    },
    notes: `طلب عقاري مخصص (لم يُعثر على نتائج مطابقة لبحثه)${note ? ` — المواصفات: ${note}` : ''}`,
    createdAt: new Date().toISOString()
  };
}
