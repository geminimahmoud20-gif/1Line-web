import { m } from 'motion/react';
import { fadeUp } from './motionPresets';
import { cx } from './cx';

// The one header every CRM screen uses: title, one-line description, the main actions, then filters.
// meta: a short status line that stays on phones («آخر تحديث»). compact: title and actions share one line at every width.
// On phones the description hides and actions scroll sideways, so the list starts in the first screen.
export default function PageHeader({ title, description, actions = null, filters = null, meta = null, compact = false }) {
  return (
    <m.header className={cx('ui-page-head', compact && 'ui-page-head--compact')} variants={fadeUp} initial="hidden" animate="show">
      <div className="ui-page-head__titles">
        <h1 className="ui-page-head__title">{title}</h1>
        {description && <p className="ui-page-head__desc">{description}</p>}
        {meta && <p className="ui-page-head__meta">{meta}</p>}
      </div>
      {actions && <div className="ui-page-head__actions">{actions}</div>}
      {filters && <div className="ui-page-head__filters">{filters}</div>}
    </m.header>
  );
}
