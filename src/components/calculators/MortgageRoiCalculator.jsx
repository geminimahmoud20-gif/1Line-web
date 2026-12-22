import { useState, useMemo, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Calculator, TrendingUp, Sparkles, Copy, Check, Building2, Landmark, Handshake, ShieldCheck, Search } from 'lucide-react';
import { trackEvent } from '../../utils/visitorTracker';
import { getWhatsAppUrl, getDynamicPhone } from '../../utils/founderCmsData';
import { formatCurrencyPrice } from '../../utils/currencyAndBenchmark';
import '../../styles/roi-years.css';
import { roiPlan } from '../../utils/roiPlan';
import './MortgageRoiCalculator.app.css';

// Big amounts read as 3,500,000 while typing; the field takes digits only
const groupDigits = (n) => (Number(n) > 0 ? Number(n).toLocaleString('en-US') : '');
const onlyDigits = (v) => String(v).replace(/[^\d]/g, '');

export default function MortgageRoiCalculator({ 
  lang = 'ar', 
  currency = 'EGP',
  initialPrice = 3500000,
  initialDownpaymentPercent = 20,
  initialYears = 5,
  // Listing pages pass 0 when the seller/developer plan is interest-free, so the calculator
  // opens on the same monthly figure the listing shows instead of inventing a 12% bank rate.
  initialInterestRate = 12,
  initialMonthlyRent = 18000,
  rentIsEstimate = true,
  showCatalogLink = false
}) {
  const [activeTab, setActiveTab] = useState('mortgage'); // 'mortgage' | 'roi'
  const [price, setPrice] = useState(initialPrice);
  const [downpaymentPercent, setDownpaymentPercent] = useState(initialDownpaymentPercent);
  const [years, setYears] = useState(initialYears);
  const [interestRate, setInterestRate] = useState(initialInterestRate); // Annual rate in % (step 1%)
  const [copied, setCopied] = useState(false);

  // Once per mount: the visitor opened the calculator, whether or not they ever finish adjusting it.
  useEffect(() => { trackEvent('calculator_opened'); }, []);

  // Report a real use of the calculator once the visitor stops adjusting it (not on first render):
  // the price, down payment and years they try say a lot about their budget.
  const initialPlan = useRef({ price, downpaymentPercent, years });
  useEffect(() => {
    const first = initialPlan.current;
    if (first.price === price && first.downpaymentPercent === downpaymentPercent && first.years === years) return undefined;
    const t = setTimeout(() => {
      trackEvent('calculator_used', { price, downPct: downpaymentPercent, years, type: activeTab });
      initialPlan.current = { price, downpaymentPercent, years };
    }, 2500);
    return () => clearTimeout(t);
  }, [price, downpaymentPercent, years, activeTab]);

  // ROI States
  const [monthlyRent, setMonthlyRent] = useState(initialMonthlyRent);
  const [annualAppreciation, setAnnualAppreciation] = useState(15); // Capital growth %
  const [rentGrowth, setRentGrowth] = useState(10); // yearly rent rise %
  const [vacantMonths, setVacantMonths] = useState(1); // months a year with no tenant
  const isAr = lang === 'ar';

  // Prices are in EGP; for visitors browsing in another currency the copied plan adds the equivalent
  const formatCurrency = (valInEgp) => {
    const formatted = formatCurrencyPrice(valInEgp, currency, lang);
    return `${formatted.primary} ${formatted.symbol}${formatted.approx ? ` (${formatted.approx})` : ''}`;
  };

  // Egyptian Financing Programs Presets (Reflected on 2026 banking rates)
  const FINANCING_PROGRAMS = [
    { id: 'dev_0', name_ar: 'تقسيط مباشر من المالك / المطور (0% فائدة)', name_en: 'Direct Developer Plan 0%', rate: 0, desc_ar: 'سداد مباشر بدون وساطة بنكية أو فوائد تمويلية', icon: Handshake },
    { id: 'bank_market', name_ar: 'تمويل عقاري بنكي حر (26% متناقصة)', name_en: 'Commercial Bank Mortgage (26%)', rate: 26, desc_ar: 'وفق أسعار الكوريدور المصرفية والبنك المركزي الحالية', icon: Building2 },
    { id: 'islamic_murabaha', name_ar: 'مرابحة بنكية إسلامية (16% ربح سنوي)', name_en: 'Islamic Murabaha (16% Flat)', rate: 16, desc_ar: 'صيغة مرابحة إسلامية معتمدة بهامش ربح سنوي محدد', icon: Landmark },
    { id: 'cbe_subsidized', name_ar: 'مبادرات الإسكان المدعومة (سقف سعر محدد)', name_en: 'CBE Subsidized Program', rate: 8, desc_ar: 'خاصة بمحدودي ومتوسطي الدخل ولها شروط دخل وسقف للوحدة', icon: Landmark, restricted: true },
  ];

  // Mortgage Calculations
  const downPaymentAmount = useMemo(() => {
    return Math.round((price * downpaymentPercent) / 100);
  }, [price, downpaymentPercent]);

  const loanAmount = useMemo(() => {
    return Math.max(0, price - downPaymentAmount);
  }, [price, downPaymentAmount]);

  const effectiveRate = typeof interestRate === 'number' ? interestRate : (parseFloat(interestRate) || 0);
  const effectiveYears = typeof years === 'number' ? years : (parseInt(years) || 1);

  const monthlyInstallment = useMemo(() => {
    if (loanAmount <= 0) return 0;
    const monthlyRate = (effectiveRate / 100) / 12;
    const totalMonths = Math.max(1, effectiveYears * 12);
    if (monthlyRate === 0) return Math.round(loanAmount / totalMonths);
    const factor = Math.pow(1 + monthlyRate, totalMonths);
    if (factor <= 1) return Math.round(loanAmount / totalMonths);
    const monthly = (loanAmount * monthlyRate * factor) / (factor - 1);
    return isFinite(monthly) && monthly > 0 ? Math.round(monthly) : Math.round(loanAmount / totalMonths);
  }, [loanAmount, effectiveRate, effectiveYears]);

  const totalPaid = useMemo(() => {
    return downPaymentAmount + (monthlyInstallment * effectiveYears * 12);
  }, [downPaymentAmount, monthlyInstallment, effectiveYears]);

  const totalInterest = useMemo(() => {
    return Math.max(0, totalPaid - price);
  }, [totalPaid, price]);

  // Visual Breakdown Percentages for Progress Bar (Consistent with Property Price)
  const downpaymentShare = downpaymentPercent;
  const principalShare = Math.max(0, 100 - downpaymentPercent);

  // Dynamic slider track fill percentages for active color fill
  const priceFillPct = Math.min(100, Math.max(0, ((price - 500000) / (20000000 - 500000)) * 100));
  const downpaymentFillPct = Math.min(100, Math.max(0, ((downpaymentPercent - 10) / (80 - 10)) * 100));
  const yearsFillPct = Math.min(100, Math.max(0, ((effectiveYears - 1) / (30 - 1)) * 100));
  const interestFillPct = Math.min(100, Math.max(0, (effectiveRate / 24) * 100));
  const rentFillPct = Math.min(100, Math.max(0, ((monthlyRent - 2000) / (100000 - 2000)) * 100));
  const growthFillPct = Math.min(100, Math.max(0, ((annualAppreciation - 3) / (35 - 3)) * 100));

  // ROI Calculations
  // Upkeep, empty months, rising rent and the 2.5% sale tax (utils/roiPlan)
  const plan = useMemo(() => roiPlan({ price, monthlyRent, growthPct: annualAppreciation, rentGrowthPct: rentGrowth, vacantMonths }),
    [price, monthlyRent, annualAppreciation, rentGrowth, vacantMonths]);
  const annualGrossRent = monthlyRent * 12;
  const netYield = plan.netYield.toFixed(2);
  const estimatedValueAfter5Years = plan.saleValue;

  const handleCopyPlan = () => {
    const text = isAr 
      ? `🏢 خطة التمويل والأقساط - 1Line Real Estate (${currency})\n` +
        `• سعر الوحدة: ${formatCurrency(price)}\n` +
        `• المقدم المطلوب (${downpaymentPercent}%): ${formatCurrency(downPaymentAmount)}\n` +
        `• القسط الشهري: ${formatCurrency(monthlyInstallment)}\n` +
        `• مدة التقسيط: ${years} سنوات (${years * 12} شهر)\n` +
        `• معدل الفائدة/المرابحة: ${interestRate}%\n` +
        `• إجمالي المبلغ المسترد: ${formatCurrency(totalPaid)}\n` +
        `📞 للاستفسار وحجز الوحدة: ${getDynamicPhone()}`
      : `🏢 Mortgage & Payment Plan - 1Line Real Estate (${currency})\n` +
        `• Price: ${formatCurrency(price)}\n` +
        `• Downpayment (${downpaymentPercent}%): ${formatCurrency(downPaymentAmount)}\n` +
        `• Monthly Installment: ${formatCurrency(monthlyInstallment)}\n` +
        `• Duration: ${years} Years\n` +
        `• Rate: ${interestRate}%\n` +
        `• Total Repayment: ${formatCurrency(totalPaid)}\n` +
        `📞 Hotline & Booking: ${getDynamicPhone()}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    trackEvent('calculator_used', { price, downPct: downpaymentPercent, years, type: activeTab });
    setTimeout(() => setCopied(false), 3000);
  };

  // Handler for custom EGP downpayment amount input
  const handleDownpaymentAmountChange = (val) => {
    const numericVal = Math.max(0, parseInt(val) || 0);
    if (price > 0) {
      const calculatedPct = Math.min(80, Math.max(10, Math.round((numericVal / price) * 100)));
      setDownpaymentPercent(calculatedPct);
    }
  };

  return (
    <div className="calculator-wrapper-box">
      {/* Top Controls: Tabs & Expat Currency Switcher */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '22px', flexWrap: 'wrap', gap: '12px' }}>
        {/* Centered Tab Switcher */}
        <div className="calc-tab-switcher-centered" style={{ margin: 0 }}>
          <button
            type="button"
            className={`calc-tab-btn ${activeTab === 'mortgage' ? 'active' : ''}`}
            onClick={() => setActiveTab('mortgage')}
          >
            <Calculator size={16} />
            <span>{isAr ? 'حاسبة التمويل والأقساط' : 'Mortgage & Installments'}</span>
          </button>
          <button
            type="button"
            className={`calc-tab-btn ${activeTab === 'roi' ? 'active' : ''}`}
            onClick={() => setActiveTab('roi')}
          >
            <TrendingUp size={16} />
            <span>{isAr ? 'تحليل العائد الاستثماري (ROI)' : 'Investment ROI Analysis'}</span>
          </button>
        </div>

      </div>

      <div className="calc-main-grid">
        {/* Input Sliders & Controls Column */}
        <div className="calc-inputs-column">
          
          {/* 1. Property Price (Direct Type + Range + Presets) */}
          <div className="calc-input-card">
            <div className="calc-label-row">
              <label className="calc-field-title">
                {isAr ? 'سعر العقار الإجمالي' : 'Total Property Price'}
              </label>
              <div className="calc-direct-input-wrap">
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  min="300000"
                  max="50000000"
                  step="25000"
                  value={groupDigits(price)}
                  onChange={(e) => setPrice(Math.min(50000000, Math.max(0, parseInt(onlyDigits(e.target.value)) || 0)))}
                  className="direct-num-input"
                  title={isAr ? 'اكتب السعر هنا مباشرة' : 'Type price directly'}
                />
                <span className="direct-curr-tag">{isAr ? 'ج.م' : 'EGP'}</span>
              </div>
            </div>

            {/* Slider with Active Gradient Fill & LTR Alignment */}
            <div className="calc-slider-track-wrap">
              <input
                type="range"
                min="500000"
                max="20000000"
                step="25000"
                value={Math.min(20000000, Math.max(500000, price))}
                onChange={(e) => setPrice(parseInt(e.target.value))}
                className="calc-range"
                style={{
                  background: `linear-gradient(to right, #0d48a1 0%, #0d48a1 ${priceFillPct}%, #e2e8f0 ${priceFillPct}%, #e2e8f0 100%)`
                }}
              />
              <div className="calc-range-limits-ltr">
                <span>{isAr ? '500 ألف' : '500K'}</span>
                <span>{isAr ? '10 مليون' : '10M'}</span>
                <span>{isAr ? '20 مليون' : '20M'}</span>
              </div>
            </div>
            
            {/* Quick Price Preset Chips (Ascending Order) */}
            <div className="calc-quick-chips-row">
              {[1500000, 2500000, 3500000, 5000000, 8000000, 12000000].map((pVal) => (
                <button
                  key={pVal}
                  type="button"
                  className={`calc-chip-btn ${price === pVal ? 'active' : ''}`}
                  onClick={() => setPrice(pVal)}
                >
                  {(pVal / 1000000).toLocaleString('en-US')} {isAr ? 'مليون' : 'M'}
                </button>
              ))}
            </div>
          </div>

          {activeTab === 'mortgage' ? (
            <>
              {/* 2. Downpayment % & Amount (1% Precision Slider + Direct % & EGP Typing) */}
              <div className="calc-input-card">
                <div className="calc-label-row">
                  <label className="calc-field-title">
                    {isAr ? 'نسبة وقيمة الدفعة الأولى (المقدم)' : 'Downpayment (Percentage & Amount)'}
                  </label>
                  
                  {/* Dual Direct Input (Percentage % & Amount EGP) */}
                  <div className="calc-dual-inputs-group">
                    <div className="calc-direct-input-wrap mini-wrap">
                      <input
                        type="number"
                        min="5"
                        max="80"
                        step="1"
                        value={downpaymentPercent}
                        onChange={(e) => setDownpaymentPercent(Math.min(80, Math.max(1, parseInt(e.target.value) || 1)))}
                        className="direct-num-input"
                        aria-label={isAr ? 'نسبة الدفعة الأولى بالمائة' : 'Downpayment percentage'}
                        title={isAr ? 'اكتب نسبة المقدم مباشرة' : 'Type downpayment percentage'}
                      />
                      <span className="direct-curr-tag">%</span>
                    </div>

                    <div className="calc-direct-input-wrap">
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        min="50000"
                        max={price}
                        step="10000"
                        value={groupDigits(downPaymentAmount)}
                        onChange={(e) => handleDownpaymentAmountChange(onlyDigits(e.target.value))}
                        className="direct-num-input"
                        aria-label={isAr ? 'قيمة الدفعة الأولى بالجنيه' : 'Downpayment amount in EGP'}
                        title={isAr ? 'اكتب قيمة المقدم بالجنيه مباشرة' : 'Type downpayment amount in EGP'}
                      />
                      <span className="direct-curr-tag">{isAr ? 'ج.م' : 'EGP'}</span>
                    </div>
                  </div>
                </div>

                {/* Slider with exact 1% Precision & Active Fill */}
                <div className="calc-slider-track-wrap">
                  <input
                    type="range"
                    min="10"
                    max="80"
                    step="1"
                    value={downpaymentPercent}
                    onChange={(e) => setDownpaymentPercent(parseInt(e.target.value))}
                    className="calc-range"
                    style={{
                      background: `linear-gradient(to right, #f59e0b 0%, #f59e0b ${downpaymentFillPct}%, #e2e8f0 ${downpaymentFillPct}%, #e2e8f0 100%)`
                    }}
                  />
                  <div className="calc-range-limits-ltr">
                    <span>10%</span>
                    <span>40%</span>
                    <span>80%</span>
                  </div>
                </div>

                {/* Quick Downpayment % Chips (Ascending Order) */}
                <div className="calc-quick-chips-row">
                  {[10, 15, 20, 25, 30, 40, 50].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      className={`calc-chip-btn ${downpaymentPercent === pct ? 'active' : ''}`}
                      onClick={() => setDownpaymentPercent(pct)}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Repayment Duration (Direct Typing + 1-Year Step Slider + Chips) */}
              <div className="calc-input-card">
                <div className="calc-label-row">
                  <label className="calc-field-title">
                    {isAr ? 'مدة التقسيط وسنوات السداد' : 'Repayment Duration'}
                  </label>
                  <div className="calc-direct-input-wrap">
                    <input
                      type="number"
                      min="1"
                      max="30"
                      step="1"
                      value={years === '' ? '' : years}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '') {
                          setYears('');
                        } else {
                          const parsed = parseInt(val);
                          setYears(isNaN(parsed) ? '' : Math.min(30, Math.max(1, parsed)));
                        }
                      }}
                      onBlur={() => {
                        if (years === '' || isNaN(years)) {
                          setYears(5);
                        }
                      }}
                      className="direct-num-input"
                      aria-label={isAr ? 'عدد سنوات التقسيط' : 'Duration in years'}
                      title={isAr ? 'اكتب عدد السنوات مباشرة' : 'Type duration in years'}
                    />
                    <span className="direct-curr-tag">{isAr ? 'سنوات' : 'Yrs'}</span>
                  </div>
                </div>

                {/* Range Slider 1-Year Step & Active Fill */}
                <div className="calc-slider-track-wrap">
                  <input
                    type="range"
                    min="1"
                    max="30"
                    step="1"
                    value={effectiveYears}
                    onChange={(e) => setYears(parseInt(e.target.value))}
                    className="calc-range"
                    style={{
                      background: `linear-gradient(to right, #0d48a1 0%, #0d48a1 ${yearsFillPct}%, #e2e8f0 ${yearsFillPct}%, #e2e8f0 100%)`
                    }}
                  />
                  <div className="calc-range-limits-ltr">
                    <span>{isAr ? 'سنة واحدة' : '1 Year'}</span>
                    <span>{isAr ? '7 سنوات' : '7 Years'}</span>
                    <span>{isAr ? '30 سنة' : '30 Years'}</span>
                  </div>
                </div>

                {/* Quick Duration Chips (Ascending Order) */}
                <div className="calc-quick-chips-row">
                  {[1, 2, 3, 5, 7, 10, 15].map((y) => (
                    <button
                      key={y}
                      type="button"
                      className={`calc-chip-btn ${years === y ? 'active' : ''}`}
                      onClick={() => setYears(y)}
                    >
                      {y} {isAr ? (y === 1 ? 'سنة' : (y === 2 ? 'سنتين' : 'سنوات')) : 'Yrs'} ({y * 12} {isAr ? 'شهر' : 'mo'})
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. Financing Rate & Egyptian Programs (1% Step Slider + Direct % Input + 4 Presets) */}
              <div className="calc-input-card">
                <div className="calc-label-row">
                  <label className="calc-field-title">
                    {isAr ? 'معدل الفائدة أو المرابحة السنوية' : 'Annual Margin / Interest Rate'}
                  </label>
                  <div className="calc-direct-input-wrap mini-wrap">
                    <input
                      type="number"
                      min="0"
                      max="30"
                      step="0.5"
                      value={interestRate === '' ? '' : interestRate}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '') {
                          setInterestRate('');
                        } else {
                          const parsed = parseFloat(val);
                          setInterestRate(isNaN(parsed) ? '' : Math.min(50, Math.max(0, parsed)));
                        }
                      }}
                      onBlur={() => {
                        if (interestRate === '' || isNaN(interestRate)) {
                          setInterestRate(0);
                        }
                      }}
                      className="direct-num-input"
                      aria-label={isAr ? 'معدل الفائدة أو المرابحة' : 'Interest rate'}
                      title={isAr ? 'اكتب نسبة الفائدة أو المرابحة مباشرة' : 'Type interest rate'}
                    />
                    <span className="direct-curr-tag">%</span>
                  </div>
                </div>

                {/* Slider with 1% Precision & Active Fill */}
                <div className="calc-slider-track-wrap">
                  <input
                    type="range"
                    min="0"
                    max="24"
                    step="1"
                    value={effectiveRate}
                    onChange={(e) => setInterestRate(parseFloat(e.target.value))}
                    className="calc-range"
                    style={{
                      background: `linear-gradient(to right, #0d48a1 0%, #0d48a1 ${interestFillPct}%, #e2e8f0 ${interestFillPct}%, #e2e8f0 100%)`
                    }}
                  />
                  <div className="calc-range-limits-ltr">
                    <span>0%</span>
                    <span>12%</span>
                    <span>24%</span>
                  </div>
                </div>

                {/* Egyptian Financing Program Cards */}
                <div className="calc-programs-grid">
                  {FINANCING_PROGRAMS.map((prog) => {
                    const Icon = prog.icon;
                    const isActive = interestRate === prog.rate;
                    return (
                      <button
                        key={prog.id}
                        type="button"
                        className={`calc-program-card ${isActive ? 'active' : ''}`}
                        onClick={() => setInterestRate(prog.rate)}
                      >
                        <div className="prog-card-top">
                          <Icon size={14} className={isActive ? 'text-gold' : 'text-primary'} />
                          <strong className="prog-rate-tag">{prog.rate}%</strong>
                        </div>
                        <div className="prog-name">{isAr ? prog.name_ar : prog.name_en}</div>
                        <div className="prog-desc">{isAr ? prog.desc_ar : prog.name_en}</div>
                      </button>
                    );
                  })}
                </div>
                {FINANCING_PROGRAMS.some((prog) => prog.restricted && prog.rate === interestRate) && (
                  <p className="calc-program-note" role="note" style={{ margin: '10px 0 0', fontSize: 'var(--text-xs, 12px)', lineHeight: 1.6, color: 'var(--text-muted)' }}>
                    {isAr
                      ? 'المبادرات المدعومة مش لأي وحدة: ليها سقف لسعر الوحدة وحد للدخل وشروط ترخيص، ومدتها ممكن توصل لعشرات السنين. الرقم هنا تقديري، والشروط والسقف الحاليين بيحددهم البنك.'
                      : 'Subsidised initiatives have a unit-price cap, income limits and licensing conditions, with longer terms. This is an estimate; the bank sets the current terms and caps.'}
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              {/* ROI: Expected Monthly Rent (Direct EGP Input + Range Slider) */}
              <div className="calc-input-card">
                <div className="calc-label-row">
                  <label className="calc-field-title">{isAr ? 'الإيجار الشهري المتوقع' : 'Expected Monthly Rent'}</label>
                  <div className="calc-direct-input-wrap">
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      min="2000"
                      max="200000"
                      step="500"
                      value={groupDigits(monthlyRent)}
                      onChange={(e) => setMonthlyRent(Math.max(0, parseInt(onlyDigits(e.target.value)) || 0))}
                      className="direct-num-input"
                      aria-label={isAr ? 'الإيجار الشهري المتوقع بالجنيه' : 'Expected monthly rent'}
                    />
                    <span className="direct-curr-tag">{isAr ? 'ج.م' : 'EGP'}</span>
                  </div>
                </div>
                
                <div className="calc-slider-track-wrap">
                  <input
                    type="range"
                    min="2000"
                    max="100000"
                    step="500"
                    value={monthlyRent}
                    onChange={(e) => setMonthlyRent(parseInt(e.target.value))}
                    className="calc-range"
                    style={{
                      background: `linear-gradient(to right, #0d48a1 0%, #0d48a1 ${rentFillPct}%, #e2e8f0 ${rentFillPct}%, #e2e8f0 100%)`
                    }}
                  />
                  <div className="calc-range-limits-ltr">
                    <span>2,000</span>
                    <span>50,000</span>
                    <span>100,000</span>
                  </div>
                </div>

                <div className="calc-quick-chips-row">
                  {[10000, 15000, 20000, 30000, 45000, 60000].map((rVal) => (
                    <button
                      key={rVal}
                      type="button"
                      className={`calc-chip-btn ${monthlyRent === rVal ? 'active' : ''}`}
                      onClick={() => setMonthlyRent(rVal)}
                    >
                      {rVal.toLocaleString('en-US')} {isAr ? 'ج.م' : 'EGP'}
                    </button>
                  ))}
                </div>
              </div>

              {/* ROI: Expected Annual Appreciation (1% Precision Slider + Direct % Typing) */}
              <div className="calc-input-card">
                <div className="calc-label-row">
                  <label className="calc-field-title">{isAr ? 'زيادة سعر العقار في السنة' : 'Annual Capital Appreciation'}</label>
                  <div className="calc-direct-input-wrap mini-wrap">
                    <input
                      type="number"
                      min="2"
                      max="40"
                      step="1"
                      value={annualAppreciation}
                      onChange={(e) => setAnnualAppreciation(Math.min(50, Math.max(1, parseInt(e.target.value) || 1)))}
                      className="direct-num-input"
                      aria-label={isAr ? 'معدل نمو سعر العقار السنوي' : 'Annual appreciation rate'}
                    />
                    <span className="direct-curr-tag">%</span>
                  </div>
                </div>

                <div className="calc-slider-track-wrap">
                  <input
                    type="range"
                    min="3"
                    max="35"
                    step="1"
                    value={annualAppreciation}
                    onChange={(e) => setAnnualAppreciation(parseInt(e.target.value))}
                    className="calc-range"
                    style={{
                      background: `linear-gradient(to right, #0d48a1 0%, #0d48a1 ${growthFillPct}%, #e2e8f0 ${growthFillPct}%, #e2e8f0 100%)`
                    }}
                  />
                  <div className="calc-range-limits-ltr">
                    <span>3%</span>
                    <span>18%</span>
                    <span>35%</span>
                  </div>
                </div>

                <div className="calc-quick-chips-row">
                  {[8, 12, 15, 18, 22, 30].map((growth) => (
                    <button
                      key={growth}
                      type="button"
                      className={`calc-chip-btn ${annualAppreciation === growth ? 'active' : ''}`}
                      onClick={() => setAnnualAppreciation(growth)}
                    >
                      {growth}% {isAr ? 'سنوياً' : '/ yr'}
                    </button>
                  ))}
                </div>
              </div>

              {/* ROI: what an owner really loses and gains on the rent */}
              <div className="calc-input-card">
                <label className="calc-field-title">{isAr ? 'شهور ممكن الوحدة تفضل فاضية في السنة' : 'Months a year without a tenant'}</label>
                <div className="calc-quick-chips-row">
                  {[0, 1, 2, 3].map((m) => (
                    <button key={m} type="button" className={`calc-chip-btn ${vacantMonths === m ? 'active' : ''}`} onClick={() => setVacantMonths(m)}>
                      {isAr ? (m === 0 ? 'ولا شهر' : m === 1 ? 'شهر' : m === 2 ? 'شهرين' : '3 شهور') : `${m} mo`}
                    </button>
                  ))}
                </div>
                <label className="calc-field-title" style={{ marginTop: '12px', display: 'block' }}>{isAr ? 'زيادة الإيجار كل سنة' : 'Yearly rent increase'}</label>
                <div className="calc-quick-chips-row">
                  {[0, 5, 10, 15].map((r) => (
                    <button key={r} type="button" className={`calc-chip-btn ${rentGrowth === r ? 'active' : ''}`} onClick={() => setRentGrowth(r)}>
                      {r === 0 ? (isAr ? 'ثابت' : 'Flat') : `${r}%`}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Output Results Summary Card (Left Column) */}
        <div className="calc-results-column">
          {activeTab === 'mortgage' ? (
            <div className="calc-results-card">
              {/* Highlight Result Header */}
              <div className="result-highlight-box">
                <span className="result-label">{isAr ? 'القسط الشهري التقديري' : 'Estimated Monthly Payment'}</span>
                <h2 className="result-primary-number">
                  {formatCurrencyPrice(monthlyInstallment, 'EGP', lang).primary} <span className="curr">{formatCurrencyPrice(monthlyInstallment, 'EGP', lang).symbol} {isAr ? '/ شهر' : '/ mo'}</span>
                </h2>
                {currency !== 'EGP' && (
                  <div style={{ fontSize: '0.74rem', color: 'var(--crm-faint)', marginTop: '4px' }}>
                    ({monthlyInstallment.toLocaleString('en-US')} ج.م / شهر)
                  </div>
                )}
                <div className="result-center-gold-line" />
              </div>

              {/* Visual Multi-Segment Allocation Bar (Consistent with Property Price) */}
              <div className="calc-visual-allocation-wrap">
                <div className="allocation-bar-header">
                  <span>{isAr ? 'توزيع سداد سعر العقار الأصلي' : 'Property Value Distribution'}</span>
                  <strong>{formatCurrency(price)}</strong>
                </div>
                <div className="multi-segment-bar">
                  <div className="seg-downpayment" style={{ width: `${downpaymentShare}%` }} title={isAr ? `المقدم: ${downpaymentShare}%` : `Downpayment: ${downpaymentShare}%`} />
                  <div className="seg-principal" style={{ width: `${principalShare}%` }} title={isAr ? `التمويل المتبقي: ${principalShare}%` : `Loan: ${principalShare}%`} />
                </div>
                <div className="allocation-legend-row">
                  <span className="legend-item"><span className="dot dot-gold" /> {isAr ? `المقدم (${downpaymentShare}%): ${formatCurrency(downPaymentAmount)}` : `Downpayment (${downpaymentShare}%)`}</span>
                  <span className="legend-item"><span className="dot dot-blue" /> {isAr ? `الممول (${principalShare}%): ${formatCurrency(loanAmount)}` : `Financed (${principalShare}%)`}</span>
                </div>
              </div>

              {/* High Contrast Breakdown List */}
              <div className="calc-breakdown-list">
                <div className="calc-breakdown-glass-row">
                  <span className="glass-row-lbl">{isAr ? 'الدفعة الأولى (المقدم)' : 'Required Downpayment'}</span>
                  <strong className="glass-row-val text-gold">{formatCurrency(downPaymentAmount)}</strong>
                </div>

                <div className="calc-breakdown-glass-row">
                  <span className="glass-row-lbl">{isAr ? 'مبلغ التمويل المتبقي' : 'Financed Balance'}</span>
                  <strong className="glass-row-val text-blue-light">{formatCurrency(loanAmount)}</strong>
                </div>

                <div className="calc-breakdown-glass-row">
                  <span className="glass-row-lbl">{isAr ? 'إجمالي الفائدة / المرابحة على المدة' : 'Total Est. Margin'}</span>
                  <strong className="glass-row-val">{formatCurrency(totalInterest)}</strong>
                </div>

                <div className="calc-breakdown-glass-row total-highlight-row">
                  <span className="glass-row-lbl">{isAr ? 'إجمالي المدفوعات الكلية' : 'Total Repayment'}</span>
                  <strong className="glass-row-val text-success">{formatCurrency(totalPaid)}</strong>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="calc-card-footer" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {showCatalogLink && Number(price) > 0 && (
                  <Link
                    to={`/properties?maxPrice=${Math.round(Number(price))}&paymentPlan=installments`}
                    className="btn btn-primary btn-full calc-cta-btn"
                  >
                    <Search size={16} />
                    <span>{isAr ? 'اعرض عقارات تناسب القسط ده' : 'Show properties fitting this plan'}</span>
                  </Link>
                )}

                <a
                  href={getWhatsAppUrl(`مرحباً 1Line، أريد الاستفسار عن تمويل عقار بقيمة ${formatCurrency(price)} وقسط شهري ${formatCurrency(monthlyInstallment)} بنظام ${interestRate}% لمدة ${years} سنوات.`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={showCatalogLink ? 'btn btn-outline btn-full' : 'btn btn-primary btn-full calc-cta-btn'}
                  style={showCatalogLink ? { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' } : undefined}
                >
                  <Sparkles size={16} className="text-gold" />
                  <span>{isAr ? 'طلب موافقة تمويل مبدئية فورية' : 'Request Instant Pre-Approval'}</span>
                </a>

                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={handleCopyPlan}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '0.84rem' }}
                >
                  {copied ? <Check size={14} style={{ color: 'var(--emerald)' }} /> : <Copy size={14} />}
                  <span>{copied ? (isAr ? 'تم نسخ الخطة للحافظة! 📋' : 'Plan Copied!') : (isAr ? 'نسخ خطة الأقساط للمشاركة' : 'Copy Payment Breakdown')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="calc-results-card roi-results">
              <div className="result-highlight-box">
                <span className="result-label">{isAr ? 'صافي العائد من الإيجار في السنة' : 'Net Rental Yield'}</span>
                <h2 className="result-primary-number text-success">
                  {netYield}% <span className="curr">{isAr ? 'سنوياً' : '/ year'}</span>
                </h2>
                <span className="result-label" style={{ marginTop: '4px' }}>
                  {isAr ? `قبل المصاريف ${plan.grossYield.toFixed(2)}%` : `Gross ${plan.grossYield.toFixed(2)}%`}
                </span>
                <div className="result-center-gold-line bg-success" />
              </div>

              <div className="calc-breakdown-list">
                <div className="calc-breakdown-glass-row">
                  <span className="glass-row-lbl">{isAr ? 'الإيجار في السنة' : 'Gross annual rent'}</span>
                  <strong className="glass-row-val text-gold">{formatCurrency(annualGrossRent)}</strong>
                </div>
                <div className="calc-breakdown-glass-row">
                  <span className="glass-row-lbl">
                    {isAr
                      ? `ناقص صيانة${plan.vacant ? ` و${plan.vacant === 1 ? 'شهر' : plan.vacant === 2 ? 'شهرين' : `${plan.vacant} شهور`} فاضية` : ''}`
                      : `Less upkeep${plan.vacant ? ` and ${plan.vacant} empty month(s)` : ''}`}
                  </span>
                  <strong className="glass-row-val">{formatCurrency(plan.firstYearCosts)}</strong>
                </div>
                <div className="calc-breakdown-glass-row">
                  <span className="glass-row-lbl">{isAr ? 'صافي الإيجار في أول سنة' : 'Net rent, first year'}</span>
                  <strong className="glass-row-val text-success">{formatCurrency(plan.firstYearNet)}</strong>
                </div>
                <div className="calc-breakdown-glass-row">
                  <span className="glass-row-lbl">{isAr ? 'سعر العقار المتوقع بعد 5 سنين' : 'Est. property value after 5 yrs'}</span>
                  <strong className="glass-row-val text-blue-light">{formatCurrency(estimatedValueAfter5Years)}</strong>
                </div>
                <div className="calc-breakdown-glass-row">
                  <span className="glass-row-lbl">{isAr ? 'ناقص ضريبة التصرفات عند البيع (2.5%)' : 'Less sale tax (2.5%)'}</span>
                  <strong className="glass-row-val">{formatCurrency(plan.saleTax)}</strong>
                </div>
                <div className="calc-breakdown-glass-row total-highlight-row">
                  <span className="glass-row-lbl">
                    {isAr ? 'صافي ربحك في 5 سنين (الإيجار + زيادة السعر)' : '5-yr net profit (rent + price increase)'}
                    <small style={{ display: 'block', opacity: 0.8, fontWeight: 500 }}>
                      {isAr
                        ? `يعني ${plan.profitPct.toFixed(0)}% من سعر الشراء، حوالي ${plan.yearlyPct.toFixed(1)}% في السنة`
                        : `${plan.profitPct.toFixed(0)}% of the price, about ${plan.yearlyPct.toFixed(1)}% a year`}
                    </small>
                  </span>
                  <strong className="glass-row-val text-success">{formatCurrency(plan.profit)}</strong>
                </div>
              </div>

              <div style={{
                fontSize: '0.71rem',
                color: '#cbd5e1',
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                padding: '7px 12px',
                borderRadius: '8px',
                margin: '8px 0 10px',
                lineHeight: 1.6
              }}>
                {isAr
                  ? `الصيانة محسوبة ${plan.upkeep.toLocaleString('en-US')} ج.م في السنة (0.5% من السعر). ${plan.paybackYears ? `الإيجار لوحده بيرجّعلك تمن الوحدة في حوالي ${plan.paybackYears} سنة. ` : ''}الأرقام تقديرية من اختياراتك، مش وعد بعائد، وقبل رسوم التسجيل والوساطة.`
                  : `Upkeep is ${plan.upkeep.toLocaleString('en-US')} EGP a year (0.5% of the price). Estimates from your choices, not a promised return; before registration and brokerage fees.`}
              </div>

              {/* 💼 Turnkey Rental Management for Investors */}
              <div style={{
                background: 'rgba(217, 119, 6, 0.12)',
                border: '1px solid rgba(217, 119, 6, 0.3)',
                borderRadius: '8px',
                padding: '10px 12px',
                margin: '6px 0 10px',
                display: 'flex',
                alignItems: 'center',
                gap: '10px'
              }}>
                <span style={{ fontSize: '1.2rem' }}>💼</span>
                <div style={{ fontSize: '0.74rem', color: '#e2e8f0', lineHeight: 1.4 }}>
                  <strong style={{ color: 'var(--crm-warn)', display: 'block' }}>
                    {isAr ? 'خدمة إدارة الإيجار للمستثمرين والمغتربين' : 'Investor Turnkey & Rental Management'}
                  </strong>
                  <span>
                    {isAr 
                      ? 'تتولى 1Line تشطيب وحدتك، اختيار مستأجر موثوق، وتحصيل العائد الدوري وإيداعه بحسابك مباشرة.' 
                      : '1Line handles furnishing, tenant vetting, and rent collection direct to your account.'}
                  </span>
                </div>
              </div>

              {/* 5-Year Capital Growth Simulation Timeline */}
              <div className="five-year-growth-card" style={{
                background: 'linear-gradient(135deg, rgba(8, 18, 38, 0.95) 0%, rgba(13, 72, 161, 0.9) 100%)',
                color: '#ffffff',
                padding: '14px',
                borderRadius: 'var(--radius-md)',
                marginTop: '12px',
                border: '1px solid rgba(255, 202, 40, 0.3)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 700 }}>
                    <Sparkles size={14} style={{ color: '#ffca28' }} />
                    <span>{isAr ? 'سعر العقار المتوقع سنة بسنة' : 'Expected value, year by year'}</span>
                  </span>
                  <span style={{
                    background: 'rgba(255, 202, 40, 0.2)',
                    color: '#ffca28',
                    border: '1px solid rgba(255, 202, 40, 0.4)',
                    padding: '2px 8px',
                    borderRadius: '4px',
                    fontSize: '0.72rem',
                    fontWeight: 700
                  }}>
                    +{Math.round(((estimatedValueAfter5Years - price) / price) * 100)}% {isAr ? 'في 5 سنين' : 'in 5 yrs'}
                  </span>
                </div>

                {/* Value year by year: five columns on a wide screen, one row per year on a phone
                    (five columns of full prices ran off the card) */}
                <ol className="roi-years">
                  {plan.years.map(({ year: yr, value: yrVal }) => {
                    const share = Math.round((yrVal / Math.max(1, estimatedValueAfter5Years)) * 100);
                    return (
                      <li key={yr} className="roi-year">
                        <span className="roi-year-label">{isAr ? `بعد ${yr === 1 ? 'سنة' : yr === 2 ? 'سنتين' : `${yr} سنين`}` : `Year ${yr}`}</span>
                        <bdi className="roi-year-value">{formatCurrency(yrVal)}</bdi>
                        <span className="roi-year-bar" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
                      </li>
                    );
                  })}
                </ol>

                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  paddingTop: '8px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.15)',
                  fontSize: '0.76rem'
                }}>
                  <span style={{ color: '#cbd5e1' }}>{isAr ? 'زيادة سعر العقار المتوقعة (5 سنين):' : 'Expected price increase (5 yrs):'}</span>
                  <strong style={{ color: '#4ADE80', fontWeight: 800, whiteSpace: 'nowrap' }}><bdi dir="ltr">+{formatCurrency(estimatedValueAfter5Years - price)}</bdi></strong>
                </div>
                <p className="roi-years-note">
                  {isAr
                    ? `محسوبة على زيادة ${annualAppreciation}% في السنة اللي اخترتها، مش وعد بعائد.`
                    : `Estimates at the ${annualAppreciation}% yearly growth you chose, not a promised return; before sale tax and fees.`}
                </p>
              </div>

              <div className="calc-card-footer" style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '12px' }}>
                <a
                  href={getWhatsAppUrl(`مرحباً 1Line، أريد دراسة جدوى استثمارية لعقار بقيمة ${formatCurrency(price)} بعائد إيجاري صافي ${netYield}% ونمو سنوي ${annualAppreciation}%`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-full calc-cta-btn"
                >
                  <TrendingUp size={16} />
                  <span>{isAr ? 'طلب استشارة استثمارية خاصة' : 'Request Investment Consultation'}</span>
                </a>

                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={handleCopyPlan}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '0.84rem' }}
                >
                  {copied ? <Check size={14} style={{ color: 'var(--emerald)' }} /> : <Copy size={14} />}
                  <span>{copied ? (isAr ? 'تم نسخ الدراسة للحافظة! 📋' : 'Study Copied!') : (isAr ? 'نسخ ملخص دراسة الجدوى' : 'Copy Feasibility Summary')}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Institutional Methodology & Recency Footnote */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '10px 16px',
          marginTop: '16px',
          background: 'rgba(11, 78, 162, 0.08)',
          border: '1px solid rgba(11, 78, 162, 0.18)',
          borderRadius: '10px',
          fontSize: '0.74rem',
          color: 'var(--text-secondary, #64748b)'
        }}>
          <ShieldCheck size={15} style={{ color: 'var(--accent-gold, #d97706)', flexShrink: 0 }} />
          <span>
            {isAr 
              ? `حسابات استرشادية للتوضيح فقط — القيم قابلة للتعديل${rentIsEstimate ? '، والإيجار ونسبة النمو افتراضات ابدأ منها ثم عدّلها' : ''}. نظام السداد الرسمي يُسلَّم لك كتابياً قبل الحجز.`
              : `Indicative only — every value is editable${rentIsEstimate ? '; rent and growth are starting assumptions' : ''}. The official payment schedule is given in writing before reservation.`}
          </span>
        </div>
      </div>
    </div>
  );
}
