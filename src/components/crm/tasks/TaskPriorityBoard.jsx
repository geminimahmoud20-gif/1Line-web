import { useState } from 'react';
import { Plus, CheckCircle2, Circle, MapPin, Clock, Phone } from 'lucide-react';
import { dueLabel } from '../../../utils/tasks';
import { getAreas } from '../../../utils/areasData';
import { shortAreaName } from '../../../utils/areaLookup';
import { PriorityPicker } from './TaskPickers';

const allAreas = getAreas();
const areaLabel = (id, areas, isAr) => shortAreaName(areas.find((a) => a.id === id), areas, isAr) || id;

/**
 * Priority Board (Kanban Columns by Priority)
 * Offers direct visual overview, quick transitions, and drag-and-drop between priority lanes.
 */
export default function TaskPriorityBoard({ tasks = [], getLead, isAr, onTick, onUpdatePriority, onOpenDetail, onCall, onQuickAdd, now }) {
  const [dragOverCol, setDragOverCol] = useState(null);

  const columns = [
    { id: 'high', title: isAr ? 'عاجلة' : 'High Priority', dotColor: 'var(--ui-danger)' },
    { id: 'normal', title: isAr ? 'عادية' : 'Normal Priority', dotColor: 'var(--ui-info)' },
    { id: 'low', title: isAr ? 'منخفضة' : 'Low Priority', dotColor: 'var(--ui-text-3)' },
    { id: 'done', title: isAr ? 'منجزة' : 'Done', dotColor: 'var(--ui-success)' }
  ];

  const handleDropOnCol = (e, targetColId) => {
    e.preventDefault();
    setDragOverCol(null);
    const taskId = e.dataTransfer.getData('text/plain');
    if (!taskId) return;

    if (targetColId === 'done') {
      const target = tasks.find((t) => t.id === taskId);
      if (target && target.status !== 'done') onTick(target);
    } else {
      onUpdatePriority(taskId, targetColId);
    }
  };

  return (
    <div className="tk-board">
      {columns.map((col) => {
        const colTasks = tasks.filter((t) => {
          if (col.id === 'done') return t.status === 'done';
          return t.status !== 'done' && (t.priority === col.id || (!t.priority && col.id === 'normal'));
        });

        const isOver = dragOverCol === col.id;

        return (
          <div
            key={col.id}
            className={`tk-board-col is-${col.id} ${isOver ? 'is-drag-over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dragOverCol !== col.id) setDragOverCol(col.id);
            }}
            onDragLeave={() => {
              if (dragOverCol === col.id) setDragOverCol(null);
            }}
            onDrop={(e) => handleDropOnCol(e, col.id)}
          >
            <div className="tk-board-col__head">
              <span className="tk-board-col__title">
                <span className="tk-priority-dot" style={{ background: col.dotColor }} />
                {col.title}
              </span>
              <span className="tk-board-col__count">{colTasks.length}</span>
              {col.id !== 'done' && (
                <button
                  type="button"
                  className="tk-board-col__add-btn"
                  onClick={() => onQuickAdd?.(col.id)}
                  title={isAr ? `إضافة مهمة ${col.title}` : `Add ${col.title} task`}
                  aria-label={isAr ? `إضافة مهمة ${col.title}` : `Add ${col.title} task`}
                >
                  <Plus size={13} />
                </button>
              )}
            </div>

            <div className="tk-board-stack">
              {colTasks.length === 0 ? (
                <div className="tk-board-empty">
                  {isOver ? (isAr ? 'أفلت المهمة هنا' : 'Drop task here') : (isAr ? 'لا توجد مهام' : 'No tasks')}
                </div>
              ) : (
                colTasks.map((t) => {
                  const lead = t.leadId ? getLead(t.leadId) : null;
                  const hasPhone = Boolean(lead && (lead.phone || lead.whatsapp));

                  return (
                    <div
                      key={t.id}
                      className="tk-board-card"
                      draggable={t.status !== 'done'}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', t.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={() => onOpenDetail(t)}
                    >
                      <div className="tk-board-card__top">
                        <button
                          type="button"
                          className="tk-card__tick"
                          onClick={(e) => { e.stopPropagation(); onTick(t); }}
                          aria-label={isAr ? 'إنجاز' : 'Done'}
                        >
                          {t.status === 'done' ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                        </button>
                        <span className="tk-board-card__title" style={{ textDecoration: t.status === 'done' ? 'line-through' : 'none' }}>
                          {t.title}
                        </span>
                      </div>

                      {t.leadName && (
                        <div className="tk-board-card__lead">
                          👤 {t.leadName}
                        </div>
                      )}

                      {t.area && (
                        <div className="tk-board-card__area">
                          <MapPin size={10} /> {areaLabel(t.area, allAreas, isAr)}
                        </div>
                      )}

                      <div className="tk-board-card__bottom" onClick={(e) => e.stopPropagation()}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Clock size={11} /> {dueLabel(t, isAr, now)}
                        </span>

                        {t.status !== 'done' && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <PriorityPicker
                              priority={t.priority || 'normal'}
                              isAr={isAr}
                              onSelect={(newPr) => onUpdatePriority(t.id, newPr)}
                            />
                            {hasPhone && (
                              <button
                                type="button"
                                className="tk-action-btn is-call"
                                style={{ width: 26, height: 26 }}
                                onClick={() => onCall(lead)}
                                title={isAr ? 'اتصال' : 'Call'}
                              >
                                <Phone size={12} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
