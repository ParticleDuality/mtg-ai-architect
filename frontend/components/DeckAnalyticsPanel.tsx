import React, { useState, useMemo } from 'react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  Tooltip, 
  ResponsiveContainer, 
  Cell, 
  PieChart, 
  Pie, 
  Legend 
} from 'recharts';
import { 
  PieChart as PieIcon, 
  Activity, 
  Droplet, 
  Flame, 
  TreePine, 
  Skull, 
  Sun, 
  CircleDot, 
  Sparkles,
  Info,
  CheckCircle2,
  AlertTriangle,
  Compass
} from 'lucide-react';
import { DeckCard, ManaColor, ScryfallCard } from '../types';

interface DeckAnalyticsPanelProps {
  cards: DeckCard[];
  commander: ScryfallCard | null;
  onPreviewCard?: (card: ScryfallCard) => void;
  onCardHover?: (card: ScryfallCard | undefined, cardName: string, event: React.MouseEvent) => void;
  onCardLeave?: () => void;
  onOpenAutoBalanceLands?: () => void;
}

interface PipCount {
  color: ManaColor;
  name: string;
  count: number;
  hex: string;
  textHex: string;
}

export const DeckAnalyticsPanel: React.FC<DeckAnalyticsPanelProps> = ({
  cards,
  commander,
  onPreviewCard,
  onCardHover,
  onCardLeave,
  onOpenAutoBalanceLands
}) => {
  const [selectedCmcFilter, setSelectedCmcFilter] = useState<string | null>(null);
  const [analyticsView, setAnalyticsView] = useState<'all' | 'curve' | 'pips' | 'types'>('all');

  // --- 1. CMC Mana Curve Computation (0 to 7+) ---
  const { curveData, avgCmc, totalNonLands, cardsByCmc } = useMemo(() => {
    const counts: Record<string, number> = {
      '0': 0, '1': 0, '2': 0, '3': 0, '4': 0, '5': 0, '6': 0, '7+': 0
    };
    const groupedCards: Record<string, DeckCard[]> = {
      '0': [], '1': [], '2': [], '3': [], '4': [], '5': [], '6': [], '7+': []
    };

    let nonLandTotal = 0;
    let cmcSum = 0;

    cards.forEach((card) => {
      const isLand = card.category === 'Land' || card.scryfallData?.type_line?.toLowerCase().includes('land');
      if (!isLand) {
        const cmc = card.scryfallData?.cmc !== undefined ? Math.floor(card.scryfallData.cmc) : 0;
        nonLandTotal += card.quantity;
        cmcSum += (card.scryfallData?.cmc || 0) * card.quantity;

        const bucket = cmc >= 7 ? '7+' : cmc.toString();
        if (counts[bucket] !== undefined) {
          counts[bucket] += card.quantity;
          groupedCards[bucket].push(card);
        }
      }
    });

    const formattedCurve = Object.keys(counts).map((key) => ({
      cmc: key,
      count: counts[key]
    }));

    const calculatedAvg = nonLandTotal > 0 ? (cmcSum / nonLandTotal).toFixed(2) : '0.00';

    return {
      curveData: formattedCurve,
      avgCmc: calculatedAvg,
      totalNonLands: nonLandTotal,
      cardsByCmc: groupedCards
    };
  }, [cards]);

  // --- 2. Color Pip Distribution in Mana Costs ---
  const { pipDistribution, totalPips, landSourcesEstimate } = useMemo(() => {
    const pips: Record<ManaColor, number> = {
      W: 0,
      U: 0,
      B: 0,
      R: 0,
      G: 0,
      C: 0
    };

    const landSources: Record<ManaColor, number> = {
      W: 0,
      U: 0,
      B: 0,
      R: 0,
      G: 0,
      C: 0
    };

    cards.forEach((card) => {
      const isLand = card.category === 'Land' || card.scryfallData?.type_line?.toLowerCase().includes('land');
      const qty = card.quantity;

      if (!isLand) {
        const costStr = card.scryfallData?.mana_cost || '';
        const symbolMatches = costStr.match(/\{([^}]+)\}/g) || [];

        symbolMatches.forEach((sym) => {
          const inner = sym.replace(/[{}]/g, '');
          if (inner === 'W') pips.W += qty;
          else if (inner === 'U') pips.U += qty;
          else if (inner === 'B') pips.B += qty;
          else if (inner === 'R') pips.R += qty;
          else if (inner === 'G') pips.G += qty;
          else if (inner === 'C') pips.C += qty;
          else if (inner.includes('/')) {
            const parts = inner.split('/');
            parts.forEach((p) => {
              if (p === 'W') pips.W += 0.5 * qty;
              else if (p === 'U') pips.U += 0.5 * qty;
              else if (p === 'B') pips.B += 0.5 * qty;
              else if (p === 'R') pips.R += 0.5 * qty;
              else if (p === 'G') pips.G += 0.5 * qty;
              else if (p === 'C') pips.C += 0.5 * qty;
            });
          }
        });
      } else {
        const typeStr = (card.scryfallData?.type_line || '').toLowerCase();
        const oracle = (card.scryfallData?.oracle_text || '').toLowerCase();

        if (typeStr.includes('plains') || oracle.includes('{w}')) landSources.W += qty;
        if (typeStr.includes('island') || oracle.includes('{u}')) landSources.U += qty;
        if (typeStr.includes('swamp') || oracle.includes('{b}')) landSources.B += qty;
        if (typeStr.includes('mountain') || oracle.includes('{r}')) landSources.R += qty;
        if (typeStr.includes('forest') || oracle.includes('{g}')) landSources.G += qty;
        if (oracle.includes('any color') || card.name.toLowerCase().includes('command tower')) {
          landSources.W += qty;
          landSources.U += qty;
          landSources.B += qty;
          landSources.R += qty;
          landSources.G += qty;
        }
      }
    });

    const colorConfig: Record<ManaColor, { name: string; hex: string; textHex: string }> = {
      W: { name: 'Blanco', hex: '#f6f3d6', textHex: '#fef08a' },
      U: { name: 'Azul', hex: '#2563eb', textHex: '#93c5fd' },
      B: { name: 'Negro', hex: '#374151', textHex: '#cbd5e1' },
      R: { name: 'Rojo', hex: '#dc2626', textHex: '#fca5a5' },
      G: { name: 'Verde', hex: '#16a34a', textHex: '#86efac' },
      C: { name: 'Incoloro', hex: '#94a3b8', textHex: '#e2e8f0' }
    };

    const totalPipCount = Object.values(pips).reduce((a, b) => a + b, 0);

    const list: PipCount[] = (['W', 'U', 'B', 'R', 'G', 'C'] as ManaColor[])
      .filter((col) => pips[col] > 0 || (commander?.color_identity?.includes(col)))
      .map((col) => ({
        color: col,
        name: colorConfig[col].name,
        count: Math.round(pips[col] * 10) / 10,
        hex: colorConfig[col].hex,
        textHex: colorConfig[col].textHex
      }));

    return {
      pipDistribution: list,
      totalPips: totalPipCount,
      landSourcesEstimate: landSources
    };
  }, [cards, commander]);

  // --- 3. Card Type Distribution ---
  const { typeDistribution, totalCardsCount, landCount } = useMemo(() => {
    const counts: Record<string, number> = {
      Creature: 0,
      Instant: 0,
      Sorcery: 0,
      Artifact: 0,
      Enchantment: 0,
      Planeswalker: 0,
      Land: 0,
      Other: 0
    };

    let total = 0;
    let lands = 0;

    cards.forEach((card) => {
      const cat = card.category || 'Other';
      const qty = card.quantity;
      counts[cat] = (counts[cat] || 0) + qty;
      total += qty;
      if (cat === 'Land') lands += qty;
    });

    const TYPE_COLORS: Record<string, string> = {
      Creature: '#22c55e',
      Instant: '#3b82f6',
      Sorcery: '#ef4444',
      Artifact: '#94a3b8',
      Enchantment: '#a855f7',
      Planeswalker: '#f59e0b',
      Land: '#ca8a04',
      Other: '#64748b'
    };

    const chartData = Object.entries(counts)
      .filter(([_, val]) => val > 0)
      .map(([name, value]) => ({
        name,
        value,
        color: TYPE_COLORS[name] || '#64748b'
      }));

    return {
      typeDistribution: chartData,
      totalCardsCount: total,
      landCount: lands
    };
  }, [cards]);

  const pipVsLandData = useMemo(() => {
    return pipDistribution.map((item) => {
      const col = item.color;
      const pipPercentage = totalPips > 0 ? (item.count / totalPips) * 100 : 0;
      const sources = landSourcesEstimate[col] || 0;
      return {
        colorName: item.name,
        color: col,
        pips: item.count,
        pipPct: Math.round(pipPercentage),
        sources,
        hex: item.hex
      };
    });
  }, [pipDistribution, totalPips, landSourcesEstimate]);

  const getColorIcon = (col: ManaColor) => {
    switch (col) {
      case 'W': return <Sun className="w-3.5 h-3.5 text-amber-200" />;
      case 'U': return <Droplet className="w-3.5 h-3.5 text-blue-400" />;
      case 'B': return <Skull className="w-3.5 h-3.5 text-slate-300" />;
      case 'R': return <Flame className="w-3.5 h-3.5 text-red-400" />;
      case 'G': return <TreePine className="w-3.5 h-3.5 text-emerald-400" />;
      default: return <CircleDot className="w-3.5 h-3.5 text-slate-400" />;
    }
  };

  return (
    <div className="space-y-4">
      {/* Navigation sub-tabs & Action for analytics */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#12141f] border border-mtg-border p-3 rounded-xl shadow-md">
        <div className="flex items-center gap-2">
          <Activity className="w-5 h-5 text-amber-400" />
          <div>
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              Panel de Analíticas y Base de Maná
              <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded font-mono font-normal">
                CMC 0 - 7+ & Pips
              </span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Evalúa la velocidad de lanzamiento, devoción de maná y equilibrio de tierras
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onOpenAutoBalanceLands && (
            <button
              onClick={onOpenAutoBalanceLands}
              className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold text-xs rounded-lg transition"
            >
              <Compass className="w-3.5 h-3.5 text-emerald-400" />
              <span>Auto-Equilibrar Tierras (37)</span>
            </button>
          )}

          <div className="flex bg-[#0c0e14] p-1 rounded-lg border border-slate-800 text-xs">
            <button
              onClick={() => setAnalyticsView('all')}
              className={`px-3 py-1 rounded font-medium transition ${
                analyticsView === 'all' ? 'bg-amber-500 text-slate-950 font-bold shadow' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Vista Completa
            </button>
            <button
              onClick={() => setAnalyticsView('curve')}
              className={`px-3 py-1 rounded font-medium transition ${
                analyticsView === 'curve' ? 'bg-amber-500 text-slate-950 font-bold shadow' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Curva (CMC)
            </button>
            <button
              onClick={() => setAnalyticsView('pips')}
              className={`px-3 py-1 rounded font-medium transition ${
                analyticsView === 'pips' ? 'bg-amber-500 text-slate-950 font-bold shadow' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Pips & Color
            </button>
            <button
              onClick={() => setAnalyticsView('types')}
              className={`px-3 py-1 rounded font-medium transition ${
                analyticsView === 'types' ? 'bg-amber-500 text-slate-950 font-bold shadow' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Tipos
            </button>
          </div>
        </div>
      </div>

      {/* Grid of Analytical Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* --- 1. CMC Mana Value Curve Section --- */}
        {(analyticsView === 'all' || analyticsView === 'curve') && (
          <div className="bg-[#12141f] border border-mtg-border rounded-xl p-4 flex flex-col justify-between shadow-lg">
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    <Activity className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                      Curva de Coste de Maná (CMC 0 a 7+)
                    </h4>
                    <span className="text-[11px] text-slate-400">
                      Excluye tierras ({totalNonLands} hechizos analizados)
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-xs font-semibold bg-slate-900 border border-slate-700 px-2.5 py-1 rounded-md text-slate-300">
                    CMC Medio: <strong className="text-amber-300 font-mono text-sm">{avgCmc}</strong>
                  </div>
                </div>
              </div>

              {/* Interactive Bar Chart */}
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={curveData}
                    margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                    onClick={(state) => {
                      if (state && state.activeLabel) {
                        const clicked = state.activeLabel.toString();
                        setSelectedCmcFilter(selectedCmcFilter === clicked ? null : clicked);
                      }
                    }}
                  >
                    <XAxis
                      dataKey="cmc"
                      stroke="#94a3b8"
                      fontSize={11}
                      tickLine={false}
                    />
                    <YAxis
                      stroke="#94a3b8"
                      fontSize={11}
                      tickLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(245, 158, 11, 0.08)' }}
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#334155',
                        borderRadius: '8px',
                        fontSize: '12px'
                      }}
                      formatter={(val: number) => [`${val} cartas`, 'Total']}
                      labelFormatter={(label) => `Coste de Maná (CMC): ${label}`}
                    />
                    <Bar dataKey="count" radius={[5, 5, 0, 0]} className="cursor-pointer">
                      {curveData.map((entry) => {
                        const isSelected = selectedCmcFilter === entry.cmc;
                        return (
                          <Cell
                            key={`cmc-cell-${entry.cmc}`}
                            fill={isSelected ? '#f59e0b' : '#d97706'}
                            opacity={selectedCmcFilter && !isSelected ? 0.45 : 1}
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2 px-1">
                <span>Haz clic en una barra para filtrar las cartas de ese coste</span>
                {selectedCmcFilter && (
                  <button
                    onClick={() => setSelectedCmcFilter(null)}
                    className="text-amber-400 hover:underline font-semibold"
                  >
                    Quitar filtro (CMC {selectedCmcFilter})
                  </button>
                )}
              </div>
            </div>

            {/* Drilldown List when CMC is clicked */}
            {selectedCmcFilter && (
              <div className="mt-3 pt-3 border-t border-slate-800 space-y-1.5 max-h-36 overflow-y-auto pr-1">
                <span className="text-[11px] font-bold text-amber-300 block">
                  Cartas con CMC {selectedCmcFilter} ({cardsByCmc[selectedCmcFilter]?.length || 0}):
                </span>
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  {cardsByCmc[selectedCmcFilter]?.map((card) => (
                    <div
                      key={card.id}
                      onClick={() => card.scryfallData && onPreviewCard && onPreviewCard(card.scryfallData)}
                      onMouseEnter={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
                      onMouseMove={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
                      onMouseLeave={() => onCardLeave && onCardLeave()}
                      className="bg-slate-900/80 hover:bg-amber-500/10 px-2 py-1 rounded border border-slate-800 hover:border-amber-500/40 cursor-pointer flex items-center justify-between truncate transition"
                    >
                      <span className="truncate text-slate-200">{card.name}</span>
                      <span className="text-[10px] text-amber-400 font-mono ml-1">
                        {card.scryfallData?.mana_cost || selectedCmcFilter}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* --- 2. Color Pip Distribution Section --- */}
        {(analyticsView === 'all' || analyticsView === 'pips') && (
          <div className="bg-[#12141f] border border-mtg-border rounded-xl p-4 flex flex-col justify-between shadow-lg">
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20">
                    <Droplet className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                      Distribución de Pips de Color (Símbolos en Costes)
                    </h4>
                    <span className="text-[11px] text-slate-400">
                      Total de símbolos analizados: <strong>{totalPips} pips</strong>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {pipDistribution.map((item) => (
                    <div
                      key={item.color}
                      className="flex items-center gap-1 text-[10px] bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800"
                    >
                      {getColorIcon(item.color)}
                      <span className="font-mono font-bold text-slate-200">{item.count}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Pip Breakdown Bars */}
              <div className="space-y-2.5 my-3">
                {pipVsLandData.map((item) => (
                  <div key={item.color} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 font-medium text-slate-200">
                        {getColorIcon(item.color as ManaColor)}
                        <span>{item.colorName}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-300 flex items-center gap-2">
                        <span className="text-amber-300 font-bold">{item.pips} pips ({item.pipPct}%)</span>
                        <span className="text-slate-500">|</span>
                        <span className="text-emerald-400 font-bold">~{item.sources} fuentes de tierra</span>
                      </div>
                    </div>

                    <div className="w-full bg-slate-900 rounded-full h-2.5 overflow-hidden flex border border-slate-800">
                      <div
                        className="h-full transition-all duration-500 rounded-full"
                        style={{
                          width: `${Math.max(4, item.pipPct)}%`,
                          backgroundColor: item.hex
                        }}
                      />
                    </div>
                  </div>
                ))}

                {pipVsLandData.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-500">
                    No se detectaron símbolos de maná coloreado en los costes.
                  </div>
                )}
              </div>
            </div>

            {/* Mana Base Recommendation Helper */}
            <div className="bg-[#0e1017] border border-slate-800/80 p-2.5 rounded-lg flex items-start gap-2 text-xs mt-2">
              <Info className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
              <div className="text-slate-300 space-y-0.5">
                <span className="font-semibold text-amber-300 block">
                  Regla de oro de Urza para Maná:
                </span>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Tus fuentes de tierra productoras de cada color deberían ser directamente proporcionales a su porcentaje de pips. Haz clic en <strong>Auto-Equilibrar Tierras</strong> para ajustar automáticamente tus duals y básicas.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* --- 3. Card Type Proportions Donut Section --- */}
        {(analyticsView === 'all' || analyticsView === 'types') && (
          <div className="bg-[#12141f] border border-mtg-border rounded-xl p-4 flex flex-col justify-between shadow-lg">
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    <PieIcon className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                      Proporciones por Tipo de Carta
                    </h4>
                    <span className="text-[11px] text-slate-400">
                      {totalCardsCount} cartas registradas
                    </span>
                  </div>
                </div>

                <span className="text-xs bg-slate-900 border border-slate-700 px-2.5 py-1 rounded-md text-amber-300 font-mono font-bold">
                  {landCount} Tierras ({totalCardsCount > 0 ? ((landCount / totalCardsCount) * 100).toFixed(0) : 0}%)
                </span>
              </div>

              {/* Donut Chart with Legend */}
              <div className="h-44 w-full flex items-center justify-center">
                {typeDistribution.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={typeDistribution}
                        cx="50%"
                        cy="50%"
                        innerRadius={36}
                        outerRadius={68}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {typeDistribution.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '8px',
                          fontSize: '12px'
                        }}
                        formatter={(val: number, name: string) => [
                          `${val} cartas (${totalCardsCount > 0 ? ((val / totalCardsCount) * 100).toFixed(0) : 0}%)`,
                          name
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <span className="text-xs text-slate-500">Agrega cartas para visualizar</span>
                )}
              </div>
            </div>

            {/* Type Legend Badges */}
            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800 text-[11px]">
              {typeDistribution.map((t) => (
                <div
                  key={t.name}
                  className="flex items-center gap-1.5 bg-[#0e1017] px-2 py-1 rounded border border-slate-800"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: t.color }}
                  />
                  <span className="text-slate-300">{t.name}:</span>
                  <strong className="text-white font-mono">{t.value}</strong>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* --- 4. Mana Base Health Scorecard --- */}
        {(analyticsView === 'all' || analyticsView === 'pips' || analyticsView === 'curve') && (
          <div className="bg-[#12141f] border border-mtg-border rounded-xl p-4 flex flex-col justify-between shadow-lg">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                    Diagnóstico de Estabilidad de Maná
                  </h4>
                  <span className="text-[11px] text-slate-400">
                    Evaluación algorítmica para Commander multijugador
                  </span>
                </div>
              </div>

              {/* Status Checklist */}
              <div className="space-y-2 text-xs">
                <div className="bg-[#0e1017] p-2.5 rounded-lg border border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {landCount >= 35 && landCount <= 39 ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                    )}
                    <span className="text-slate-300">Cantidad de Tierras</span>
                  </div>
                  <span className={`font-mono font-bold ${
                    landCount >= 35 && landCount <= 39 ? 'text-emerald-400' : 'text-amber-400'
                  }`}>
                    {landCount} tierras (Ideal: 35-38)
                  </span>
                </div>

                <div className="bg-[#0e1017] p-2.5 rounded-lg border border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {parseFloat(avgCmc) <= 3.5 ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                    )}
                    <span className="text-slate-300">Velocidad de Curva</span>
                  </div>
                  <span className={`font-mono font-bold ${
                    parseFloat(avgCmc) <= 3.5 ? 'text-emerald-400' : 'text-amber-400'
                  }`}>
                    {avgCmc} CMC (Ideal: ≤ 3.3)
                  </span>
                </div>

                <div className="bg-[#0e1017] p-2.5 rounded-lg border border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {(cardsByCmc['6']?.length || 0) + (cardsByCmc['7+']?.length || 0) <= 12 ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                    )}
                    <span className="text-slate-300">Costes Altos (6 y 7+)</span>
                  </div>
                  <span className="font-mono font-bold text-slate-200">
                    {(cardsByCmc['6']?.length || 0) + (cardsByCmc['7+']?.length || 0)} bombas / finishers
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-3 p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-lg text-[11px] text-amber-200">
              💡 <em>Consejo:</em> Puedes pulsar en <strong>Auto-Equilibrar Tierras</strong> para que el algoritmo reorganice tus tierras a 37 respetando la devoción exacta de tu mazo.
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
