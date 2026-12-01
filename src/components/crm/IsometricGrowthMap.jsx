import { useMemo } from 'react';

/**
 * Interactive 2.5D Isometric Pipeline & Bottleneck Map.
 * Renders the 6 operational stages + Audience source as 3D isometric blocks connected by
 * animated dashed flow paths. Clicking any node selects it and highlights its controls.
 * Uses CSS variables (--tone, --ui-*) exclusively so it passes design-token audits.
 */

const ISO_LAYOUT = {
  audience:      { x: 105, y: 270, kind: 'slab',     tone: 'neutral' },
  marketing:     { x: 225, y: 215, kind: 'cube',     tone: 'info' },
  qualification: { x: 365, y: 155, kind: 'hub',      tone: 'accent' },
  inventory:     { x: 475, y: 80,  kind: 'cube',     tone: 'warning' },
  capacity:      { x: 410, y: 275, kind: 'slab',     tone: 'warning' },
  closing:       { x: 545, y: 215, kind: 'cube',     tone: 'danger' },
  finance:       { x: 675, y: 155, kind: 'cylinder', tone: 'success' },
};

const FLOW_EDGES = [
  ['audience', 'marketing'],
  ['marketing', 'qualification'],
  ['inventory', 'qualification'],
  ['capacity', 'qualification'],
  ['qualification', 'closing'],
  ['closing', 'finance'],
];

const STATUS_TONE = { critical: 'danger', warning: 'warning', ok: 'success' };

function IsoCube({ size = 34, icon, isBottleneck, isSelected }) {
  const dx = size;
  const dy = size * 0.52;
  const h = size * 0.92;
  const top = `0,${-dy} ${dx},0 0,${dy} ${-dx},0`;
  const left = `${-dx},0 0,${dy} 0,${dy + h} ${-dx},${h}`;
  const right = `0,${dy} ${dx},0 ${dx},${h} 0,${dy + h}`;

  return (
    <g className={`iso-shape ${isBottleneck ? 'is-bottleneck' : ''} ${isSelected ? 'is-selected' : ''}`}>
      <ellipse className="iso-shadow" cx="0" cy={dy + h + 6} rx={dx * 0.95} ry={dy * 0.65} />
      <polygon className="iso-face iso-face--left" points={left} />
      <polygon className="iso-face iso-face--right" points={right} />
      <polygon className="iso-face iso-face--top" points={top} />
      <text className="iso-icon" x="0" y="4" textAnchor="middle">{icon}</text>
    </g>
  );
}

function IsoSlab({ size = 38, dots = false, icon, isBottleneck, isSelected }) {
  const dx = size;
  const dy = size * 0.52;
  const h = 14;
  const top = `0,${-dy} ${dx},0 0,${dy} ${-dx},0`;
  const left = `${-dx},0 0,${dy} 0,${dy + h} ${-dx},${h}`;
  const right = `0,${dy} ${dx},0 ${dx},${h} 0,${dy + h}`;

  return (
    <g className={`iso-shape ${isBottleneck ? 'is-bottleneck' : ''} ${isSelected ? 'is-selected' : ''}`}>
      <ellipse className="iso-shadow" cx="0" cy={dy + h + 6} rx={dx * 0.95} ry={dy * 0.6} />
      <polygon className="iso-face iso-face--left" points={left} />
      <polygon className="iso-face iso-face--right" points={right} />
      <polygon className="iso-face iso-face--top" points={top} />
      {dots ? (
        <g className="iso-dots">
          <circle className="ui-tone-info" cx="-10" cy="-2" r="3" />
          <circle className="ui-tone-danger" cx="4" cy="-6" r="3" />
          <circle className="ui-tone-success" cx="13" cy="2" r="3" />
          <circle className="ui-tone-warning" cx="-2" cy="6" r="3" />
        </g>
      ) : (
        <text className="iso-icon" x="0" y="3" textAnchor="middle">{icon}</text>
      )}
    </g>
  );
}

function IsoCylinder({ r = 30, h = 38, icon, isBottleneck, isSelected }) {
  const ry = r * 0.48;
  const bodyPath = `M ${-r},0 L ${-r},${h} A ${r},${ry} 0 0,0 ${r},${h} L ${r},0 Z`;
  return (
    <g className={`iso-shape ${isBottleneck ? 'is-bottleneck' : ''} ${isSelected ? 'is-selected' : ''}`}>
      <ellipse className="iso-shadow" cx="0" cy={h + ry + 5} rx={r * 0.95} ry={ry * 0.85} />
      <path className="iso-face iso-face--right" d={bodyPath} />
      <ellipse className="iso-face iso-face--top" cx="0" cy="0" rx={r} ry={ry} />
      <text className="iso-icon" x="0" y="4" textAnchor="middle">{icon}</text>
    </g>
  );
}

const ICONS = {
  audience: '👥',
  marketing: '📣',
  qualification: '⚡',
  inventory: '🏢',
  capacity: '🎯',
  closing: '🤝',
  finance: '💰',
};

export default function IsometricGrowthMap({
  stages = [],
  primaryBottleneckId = null,
  selectedStage = null,
  onSelectStage,
  projectedLeads = 0,
  isAr = true,
}) {
  const stageById = useMemo(
    () => Object.fromEntries(stages.map((s) => [s.id, s])),
    [stages]
  );

  const nodes = useMemo(() => {
    const list = [
      {
        id: 'audience',
        pos: ISO_LAYOUT.audience,
        label: isAr ? 'جمهور المشترين' : 'Buyer Audience',
        pill: isAr ? `${projectedLeads} عميل محتمل` : `${projectedLeads} prospects`,
        toneClass: 'ui-tone-info',
        clickable: false,
        isBottleneck: false,
      },
    ];
    for (const [id, pos] of Object.entries(ISO_LAYOUT)) {
      if (id === 'audience') continue;
      const st = stageById[id];
      if (!st) continue;
      const tone = st.status === 'ok' ? pos.tone : STATUS_TONE[st.status];
      list.push({
        id,
        pos,
        label: isAr ? st.label_ar : st.label_en,
        pill: isAr ? st.metricValue : st.metricEn,
        toneClass: `ui-tone-${tone}`,
        clickable: true,
        isBottleneck: primaryBottleneckId === id && st.status !== 'ok',
        status: st.status,
      });
    }
    return list;
  }, [stageById, primaryBottleneckId, projectedLeads, isAr]);

  return (
    <div className="iso-wrap" dir="ltr">
      <svg
        className="iso-svg"
        viewBox="20 15 740 345"
        role="img"
        aria-label={isAr ? 'المخطط الأيزومتري التفاعلي لمراحل النمو والاختناقات' : 'Interactive 2.5D Isometric Growth & Bottleneck Map'}
      >
        <defs>
          <pattern id="isoGridDots" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1" className="iso-grid-dot" />
          </pattern>
        </defs>

        <rect x="20" y="15" width="740" height="345" rx="18" fill="url(#isoGridDots)" />

        {/* Animated dashed flow connections */}
        <g className="iso-edges">
          {FLOW_EDGES.map(([fromId, toId]) => {
            const a = ISO_LAYOUT[fromId];
            const b = ISO_LAYOUT[toId];
            const st = stageById[toId] || stageById[fromId];
            const tone = st && st.status !== 'ok' ? STATUS_TONE[st.status] : (ISO_LAYOUT[toId]?.tone || 'info');
            return (
              <line
                key={`${fromId}-${toId}`}
                className={`iso-edge ui-tone-${tone}`}
                x1={a.x}
                y1={a.y + 10}
                x2={b.x}
                y2={b.y + 10}
              />
            );
          })}
        </g>

        {/* 2.5D Isometric Nodes */}
        {nodes.map((node) => {
          const { pos, id } = node;
          const isSel = selectedStage === id;
          const badgeY = pos.kind === 'hub' ? 66 : pos.kind === 'slab' ? 44 : 58;
          return (
            <g
              key={id}
              className={`iso-node ${node.toneClass} ${node.clickable ? 'is-clickable' : ''}`}
              transform={`translate(${pos.x}, ${pos.y})`}
              tabIndex={node.clickable ? 0 : undefined}
              role={node.clickable ? 'button' : undefined}
              aria-label={`${node.label}: ${node.pill}`}
              onClick={node.clickable ? () => onSelectStage?.(isSel ? null : id) : undefined}
              onKeyDown={node.clickable ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectStage?.(isSel ? null : id);
                }
              } : undefined}
            >
              {node.isBottleneck && (
                <circle className="iso-pulse" cx="0" cy="14" r="46" />
              )}

              {pos.kind === 'slab' && (
                <IsoSlab
                  size={id === 'audience' ? 42 : 38}
                  dots={id === 'audience'}
                  icon={ICONS[id]}
                  isBottleneck={node.isBottleneck}
                  isSelected={isSel}
                />
              )}
              {pos.kind === 'cube' && (
                <IsoCube
                  size={32}
                  icon={ICONS[id]}
                  isBottleneck={node.isBottleneck}
                  isSelected={isSel}
                />
              )}
              {pos.kind === 'hub' && (
                <IsoCube
                  size={40}
                  icon={ICONS[id]}
                  isBottleneck={node.isBottleneck}
                  isSelected={isSel}
                />
              )}
              {pos.kind === 'cylinder' && (
                <IsoCylinder
                  r={30}
                  h={36}
                  icon={ICONS[id]}
                  isBottleneck={node.isBottleneck}
                  isSelected={isSel}
                />
              )}

              {/* Stage Title */}
              <text className="iso-label" x="0" y={badgeY - 6} textAnchor="middle">
                {node.label}
              </text>

              {/* Metric Pill */}
              <g transform={`translate(0, ${badgeY + 12})`}>
                <rect
                  className={`iso-pill ${node.isBottleneck ? 'is-bottleneck' : ''}`}
                  x="-58"
                  y="-11"
                  width="116"
                  height="22"
                  rx="11"
                />
                <text className={`iso-pill-text ${node.isBottleneck ? 'is-bottleneck' : ''}`} x="0" y="3.5" textAnchor="middle">
                  {node.isBottleneck ? `⚠ ${node.pill}` : node.pill}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
