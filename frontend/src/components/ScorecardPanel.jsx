import React, { useState } from 'react';

function formatOversClient(legalBalls = 0) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export default function ScorecardPanel({ match }) {
  const inningsList = match?.innings || [];
  const [selectedIdx, setSelectedIdx] = useState(
    Math.max(0, (match?.currentInnings || 1) - 1)
  );
  const safeIdx = Math.min(selectedIdx, Math.max(0, inningsList.length - 1));
  const inn = inningsList[safeIdx];

  if (!inn) {
    return (
      <div className="card-surface p-6 text-center text-sm text-slate-400">
        Scorecard will appear once play begins.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {inningsList.length > 1 && (
        <div className="flex gap-2" role="tablist" aria-label="Select innings scorecard">
          {inningsList.map((item, idx) => (
            <button
              key={item.inningsNumber}
              type="button"
              role="tab"
              aria-selected={safeIdx === idx}
              onClick={() => setSelectedIdx(idx)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors border ${
                safeIdx === idx
                  ? 'bg-turf-500/15 text-turf-400 border-turf-500/40'
                  : 'bg-pitch-900 text-slate-400 border-pitch-700 hover:text-white'
              }`}
            >
              Innings {item.inningsNumber}: {item.battingShortName} {item.runs}/{item.wickets}
            </button>
          ))}
        </div>
      )}

      {/* Batting Table */}
      <div className="card-surface overflow-hidden">
        <div className="px-4 py-3 border-b border-pitch-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">
            {inn.battingTeam} Batting
          </h3>
          <span className="font-mono tabular-nums text-xs text-turf-400 font-semibold">
            {inn.runs}/{inn.wickets} ({inn.overs} ov)
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-pitch-850 text-slate-400 uppercase tracking-wider">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Batter</th>
                <th className="py-2.5 px-2 text-right font-semibold">R</th>
                <th className="py-2.5 px-2 text-right font-semibold">B</th>
                <th className="py-2.5 px-2 text-right font-semibold">4s</th>
                <th className="py-2.5 px-2 text-right font-semibold">6s</th>
                <th className="py-2.5 px-4 text-right font-semibold">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pitch-800/80">
              {(inn.batters || []).map((b) => {
                const sr = b.balls > 0 ? ((b.runs * 100) / b.balls).toFixed(1) : '0.0';
                const onStrike = !inn.completed && b.name === inn.striker;
                const atCrease =
                  !inn.completed && !b.isOut && (b.name === inn.striker || b.name === inn.nonStriker);
                return (
                  <tr key={b.name} className={atCrease ? 'bg-turf-500/5' : ''}>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-100">
                        {b.name}
                        {onStrike && <span className="text-turf-400 ml-1">*</span>}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {b.isOut ? b.dismissal : atCrease ? 'batting' : 'not out'}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-white">
                      {b.runs}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-400">
                      {b.balls}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-400">
                      {b.fours}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-400">
                      {b.sixes}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-300">
                      {sr}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t border-pitch-800 bg-pitch-850/50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>
            Extras: <strong className="text-slate-200">{inn.extras?.total || 0}</strong> (Wd{' '}
            {inn.extras?.wides || 0}, Nb {inn.extras?.noBalls || 0}, B {inn.extras?.byes || 0}, Lb{' '}
            {inn.extras?.legByes || 0})
          </span>
          <span>
            Total: <strong className="text-white font-mono">{inn.runs}/{inn.wickets}</strong> ({inn.overs}{' '}
            overs, RR {inn.runRate})
          </span>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="card-surface overflow-hidden">
        <div className="px-4 py-3 border-b border-pitch-800">
          <h3 className="text-sm font-bold text-white">{inn.bowlingTeam} Bowling</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-pitch-850 text-slate-400 uppercase tracking-wider">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Bowler</th>
                <th className="py-2.5 px-2 text-right font-semibold">O</th>
                <th className="py-2.5 px-2 text-right font-semibold">R</th>
                <th className="py-2.5 px-2 text-right font-semibold">W</th>
                <th className="py-2.5 px-4 text-right font-semibold">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pitch-800/80">
              {(inn.bowlers || []).map((bw) => {
                const econ =
                  bw.legalBalls > 0 ? ((bw.runs * 6) / bw.legalBalls).toFixed(2) : '0.00';
                const active = !inn.completed && bw.name === inn.currentBowler;
                return (
                  <tr key={bw.name} className={active ? 'bg-turf-500/5' : ''}>
                    <td className="py-2.5 px-4 font-semibold text-slate-100">
                      {bw.name}
                      {active && <span className="text-turf-400 ml-1">*</span>}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-300">
                      {formatOversClient(bw.legalBalls)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-300">
                      {bw.runs}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-turf-400">
                      {bw.wickets}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400">
                      {econ}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fall of Wickets */}
      {inn.fallOfWickets && inn.fallOfWickets.length > 0 && (
        <div className="card-surface p-4 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-2">
            {inn.fallOfWickets.map((fow) => (
              <span
                key={fow.wicketNumber}
                className="px-2.5 py-1 rounded-md bg-pitch-850 border border-pitch-700 text-xs text-slate-300 font-mono"
              >
                {fow.wicketNumber}-{fow.score}{' '}
                <span className="font-sans text-slate-400">
                  ({fow.playerOut}, {fow.overs})
                </span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
