import React from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie } from 'recharts';
import { DeckCard } from '../types';

interface ManaCurveProps {
  cards: DeckCard[];
}

export const ManaCurveChart: React.FC<ManaCurveProps> = ({ cards }) => {
  // Calculate Mana Curve (excluding lands)
  const curveData = [
    { cmc: '0', count: 0 },
    { cmc: '1', count: 0 },
    { cmc: '2', count: 0 },
    { cmc: '3', count: 0 },
    { cmc: '4', count: 0 },
    { cmc: '5', count: 0 },
    { cmc: '6+', count: 0 },
  ];

  const typeCounts: Record<string, number> = {
    Creature: 0,
    Instant: 0,
    Sorcery: 0,
    Artifact: 0,
    Enchantment: 0,
    Planeswalker: 0,
    Land: 0,
    Other: 0,
  };

  let totalNonLands = 0;
  let totalCmc = 0;

  cards.forEach((card) => {
    const isLand = card.category === 'Land' || card.scryfallData?.type_line?.toLowerCase().includes('land');
    const cat = card.category || 'Other';
    typeCounts[cat] = (typeCounts[cat] || 0) + card.quantity;

    if (!isLand) {
      const cmc = Math.floor(card.scryfallData?.cmc || 0);
      totalNonLands += card.quantity;
      totalCmc += (card.scryfallData?.cmc || 0) * card.quantity;

      if (cmc >= 6) {
        curveData[6].count += card.quantity;
      } else if (cmc >= 0 && cmc <= 5) {
        curveData[cmc].count += card.quantity;
      }
    }
  });

  const avgCmc = totalNonLands > 0 ? (totalCmc / totalNonLands).toFixed(2) : '0.00';

  const typePieData = Object.entries(typeCounts)
    .filter(([_, value]) => value > 0)
    .map(([key, value]) => ({ name: key, value }));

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

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-mtg-card border border-mtg-border rounded-xl p-4">
      <div>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-sm font-semibold text-amber-400">Curva de Maná (CMC)</h4>
          <span className="text-xs bg-slate-800 text-slate-300 px-2 py-0.5 rounded border border-slate-700">
            Promedio: <strong className="text-amber-300">{avgCmc}</strong>
          </span>
        </div>
        <div className="h-36 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={curveData} margin={{ top: 5, right: 10, left: -25, bottom: 0 }}>
              <XAxis dataKey="cmc" stroke="#64748b" fontSize={11} />
              <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
              <Tooltip 
                contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px', fontSize: '12px' }}
                formatter={(value: number) => [`${value} cartas`, 'Cantidad']}
              />
              <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                {curveData.map((_, index) => (
                  <Cell key={`cell-${index}`} fill="#f59e0b" />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-sm font-semibold text-amber-400">Distribución por Tipos</h4>
          <span className="text-xs text-slate-400">
            {cards.reduce((acc, c) => acc + c.quantity, 0)} cartas
          </span>
        </div>
        <div className="h-36 w-full flex items-center justify-center">
          {typePieData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={typePieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={28}
                  outerRadius={55}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {typePieData.map((entry) => (
                    <Cell key={entry.name} fill={TYPE_COLORS[entry.name] || '#64748b'} />
                  ))}
                </Pie>
                <Tooltip 
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px', fontSize: '12px' }}
                  formatter={(val: number, name: string) => [`${val} (${((val / cards.reduce((a, b) => a + b.quantity, 0)) * 100).toFixed(0)}%)`, name]}
                />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <span className="text-xs text-slate-500">Agrega cartas para ver el gráfico</span>
          )}
        </div>
      </div>
    </div>
  );
};
