import { useState, useEffect, useRef, useMemo } from 'react';
import { Search, Building, Zap, Phone, Command } from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import { canViewLeadPhone, maskPhoneNumber } from '../../utils/rbacRules';
import { normalizeArabicText } from '../../utils/semanticSearchEngine';
import { phoneMatchesQuery } from '../../utils/crmLeadViews';
import { unitDisplayCode } from '../../utils/propertyCode';

export default function CrmCommandPalette({
  isOpen,
  onClose,
  leads = [],
  properties = [],
  demands = [],
  onSelectLead,
  onSelectProperty,
  onSelectDemand,
  onAction,
  userRole = 'super_admin',
  isAr = true,
  canAdd = {}
}) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const { theme, toggleTheme } = usePreferences();

  // Focus input whenever opened
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
    }
  }
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleGlobalKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleGlobalKey);
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    return () => {
      window.removeEventListener('keydown', handleGlobalKey);
      clearTimeout(t);
    };
  }, [isOpen, onClose]);

  // Static action commands
  const quickActions = useMemo(() => [
    {
      id: 'act_add_lead',
      title_ar: 'إضافة عميل جديد',
      title_en: 'Add New Lead',
      category: 'actions',
      shortcut: 'L',
      action: () => onAction?.('add_lead')
    },
    {
      id: 'act_add_prop',
      title_ar: 'إضافة عقار جديد بالمحفظة',
      title_en: 'Add New Property',
      category: 'actions',
      shortcut: 'P',
      action: () => onAction?.('add_property')
    },
    {
      id: 'act_add_demand',
      title_ar: 'إضافة طلب مشتري',
      title_en: 'Add Buyer Demand',
      category: 'actions',
      shortcut: 'D',
      action: () => onAction?.('add_demand')
    },
    {
      id: 'act_kanban',
      title_ar: 'فتح مسار الصفقات (Kanban Deals)',
      title_en: 'Open Deals Pipeline (Kanban)',
      category: 'actions',
      shortcut: 'K',
      action: () => onAction?.('switch_tab', 'kanban')
    },
    {
      id: 'act_viewings',
      title_ar: 'المعاينات',
      title_en: 'Viewings calendar',
      category: 'actions',
      shortcut: 'V',
      action: () => onAction?.('switch_tab', 'viewings')
    },
    {
      id: 'act_matching',
      title_ar: 'المطابقات الذكية التلقائية',
      title_en: 'Open Smart AI Matching',
      category: 'actions',
      shortcut: 'M',
      action: () => onAction?.('switch_tab', 'matching')
    },
    {
      id: 'act_contracts',
      title_ar: 'نماذج الحجز المبدئي (PDF)',
      title_en: 'Open Contract Studio (PDF)',
      category: 'actions',
      shortcut: 'C',
      action: () => onAction?.('open_contract_studio')
    },
    {
      id: 'act_copywriter',
      title_ar: 'صانع المحتوى AI (إعلانات العقارات)',
      title_en: 'AI Copywriter (listing ads)',
      category: 'actions',
      shortcut: 'A',
      action: () => onAction?.('open_ai_copywriter')
    },
    {
      id: 'act_theme',
      title_ar: theme === 'dark' ? 'التحويل للوضع النهاري' : 'التحويل للوضع الليلي الفاخر',
      title_en: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
      category: 'actions',
      shortcut: 'T',
      action: () => toggleTheme?.()
    }
  ].filter((a) => {
    // Add actions only for roles that can save what they add
    const need = { act_add_lead: 'lead', act_add_prop: 'property', act_add_demand: 'demand' }[a.id];
    return !need || canAdd[need] !== false;
  }), [onAction, theme, toggleTheme, canAdd]);

  // Filtered results calculation
  const searchResults = useMemo(() => {
    const q = normalizeArabicText(query);
    const qDigits = q.replace(/\D/g, '');
    if (!q) {
      return quickActions;
    }

    const filteredActions = quickActions.filter(a =>
      normalizeArabicText(a.title_ar).includes(q) ||
      normalizeArabicText(a.title_en).includes(q)
    );

    const canViewPhone = canViewLeadPhone(userRole);

    const filteredLeads = leads
      .filter(l =>
        normalizeArabicText(l.name).includes(q) ||
        (canViewPhone && phoneMatchesQuery(l.phone, qDigits)) ||
        normalizeArabicText(l.area).includes(q)
      )
      .slice(0, 5)
      .map(l => {
        const displayPhone = l.phone ? (canViewPhone ? l.phone : maskPhoneNumber(l.phone, userRole)) : '';
        return {
          id: `lead_${l.id}`,
          title_ar: `${l.name} ${displayPhone ? `(${displayPhone})` : ''}`,
          title_en: `${l.name} ${displayPhone ? `(${displayPhone})` : ''}`,
          sub_ar: `${l.budget ? l.budget + ' ج.م' : ''} • ${l.status || 'new'}`,
          sub_en: `${l.budget ? l.budget + ' EGP' : ''} • ${l.status || 'new'}`,
          category: 'leads',
          data: l,
          action: () => onSelectLead?.(l)
        };
      });

    const filteredProperties = properties
      .filter(p =>
        normalizeArabicText(p.title_ar).includes(q) ||
        normalizeArabicText(String(p.id ?? '')).includes(q) ||
        normalizeArabicText(p.locationName_ar).includes(q)
      )
      .slice(0, 4)
      .map(p => ({
        id: `prop_${p.id}`,
        title_ar: `${unitDisplayCode(p)} — ${p.title_ar}`,
        title_en: `${unitDisplayCode(p)} — ${p.title_en || p.title_ar}`,
        sub_ar: `${p.price?.toLocaleString('en-US')} ج.م • ${p.locationName_ar || p.areaKey}`,
        sub_en: `${p.price?.toLocaleString('en-US')} EGP • ${p.locationName_ar || p.areaKey}`,
        category: 'properties',
        data: p,
        action: () => onSelectProperty?.(p)
      }));

    const filteredDemands = demands
      .filter(d =>
        normalizeArabicText(d.clientName).includes(q) ||
        normalizeArabicText(d.text_ar).includes(q) ||
        phoneMatchesQuery(d.phone, qDigits)
      )
      .slice(0, 3)
      .map(d => ({
        id: `demand_${d.id}`,
        title_ar: `طلب مشتري: ${d.clientName || d.text_ar}`,
        title_en: `Buyer Demand: ${d.clientName || d.text_ar}`,
        sub_ar: `ميزانية: ${d.budget} ج.م`,
        sub_en: `Budget: ${d.budget} EGP`,
        category: 'demands',
        data: d,
        action: () => onSelectDemand?.(d)
      }));

    return [
      ...filteredActions,
      ...filteredLeads,
      ...filteredProperties,
      ...filteredDemands
    ];
  }, [query, userRole, quickActions, leads, properties, demands, onSelectLead, onSelectProperty, onSelectDemand]);

  // Keyboard navigation inside list
  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev < searchResults.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev > 0 ? prev - 1 : searchResults.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const current = searchResults[selectedIndex];
      if (current?.action) {
        current.action();
        onClose();
      }
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="crm-command-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        className="crm-command-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={isAr ? 'لوحة الأوامر والبحث' : 'Command palette'}
        dir={isAr ? 'rtl' : 'ltr'}
      >
        {/* Search Input Bar */}
        <div className="crm-command-search-bar">
          <Search size={20} style={{ color: 'var(--crm-accent, var(--crm-accent-text))', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={isAr ? 'ابحث في العملاء، العقارات، الأوامر السريعة (Ctrl+K)...' : 'Type a command or search (Ctrl+K)...'}
            aria-label={isAr ? 'ابحث في العملاء والعقارات والأوامر' : 'Search leads, properties and commands'}
            role="combobox"
            aria-expanded={searchResults.length > 0}
            aria-controls="crm-cmdk-list"
            aria-autocomplete="list"
            aria-activedescendant={searchResults[selectedIndex] ? `crm-cmdk-opt-${selectedIndex}` : undefined}
            className="crm-command-input"
          />
          <kbd className="crm-command-kbd">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div
          ref={listRef}
          id="crm-cmdk-list"
          role="listbox"
          aria-label={isAr ? 'النتائج' : 'Results'}
          className="crm-command-results-list"
        >
          {searchResults.length === 0 ? (
            <div style={{ padding: '36px 20px', textAlign: 'center', color: 'var(--crm-muted, var(--crm-faint))' }}>
              <Search size={32} style={{ margin: '0 auto 10px', opacity: 0.4 }} />
              <p style={{ margin: 0, fontSize: 'var(--crm-text-base)' }}>
                {isAr ? `لم يتم العثور على نتائج تطابق "${query}"` : `No results found for "${query}"`}
              </p>
            </div>
          ) : (
            searchResults.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              const isAction = item.category === 'actions';
              const isLead = item.category === 'leads';
              const isProp = item.category === 'properties';

              return (
                <div
                  key={item.id}
                  id={`crm-cmdk-opt-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    item.action?.();
                    onClose();
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`crm-command-option ${isSelected ? 'is-selected' : ''}`}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                    <div
                      className="crm-command-icon-box"
                      style={{
                        background: isAction ? 'rgba(169, 130, 74, 0.12)' : isLead ? 'rgba(59, 130, 246, 0.12)' : isProp ? 'rgba(16, 185, 129, 0.12)' : 'rgba(234, 179, 8, 0.12)',
                        color: isAction ? 'var(--crm-accent)' : isLead ? 'var(--crm-info)' : isProp ? 'var(--crm-positive)' : 'var(--crm-warn)'
                      }}
                    >
                      {isAction ? <Command size={16} /> : isLead ? <Phone size={16} /> : isProp ? <Building size={16} /> : <Zap size={16} />}
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div style={{
                        fontSize: 'var(--crm-text-base)',
                        fontWeight: 700,
                        color: 'var(--crm-ink)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}>
                        {isAr ? item.title_ar : item.title_en}
                      </div>
                      {(item.sub_ar || item.sub_en) && (
                        <div style={{
                          fontSize: 'var(--crm-text-xs)',
                          color: 'var(--crm-muted)',
                          marginTop: '2px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}>
                          {isAr ? item.sub_ar : item.sub_en}
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    {item.shortcut && (
                      <kbd className="crm-command-kbd">
                        {item.shortcut}
                      </kbd>
                    )}
                    {isSelected && (
                      <span style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-accent)', fontWeight: 700 }}>
                        {isAr ? 'اضغط Enter ↵' : 'Enter ↵'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer shortcuts hint */}
        <div className="crm-command-footer">
          <div style={{ display: 'flex', gap: '14px' }}>
            <span><kbd style={{ fontWeight: 700 }}>↑↓</kbd> للتنقل</span>
            <span><kbd style={{ fontWeight: 700 }}>↵</kbd> للاختيار</span>
            <span><kbd style={{ fontWeight: 700 }}>ESC</kbd> للإغلاق</span>
          </div>
          <span style={{ fontWeight: 600 }}>1Line Operating System</span>
        </div>
      </div>
    </div>
  );
}
