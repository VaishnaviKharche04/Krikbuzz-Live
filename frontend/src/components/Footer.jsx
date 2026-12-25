import React from 'react';
import { Link } from 'react-router-dom';
import { Radio } from 'lucide-react';

export default function Footer() {
  return (
    <footer className="border-t border-pitch-800/80 bg-pitch-950/90 mt-12">
      <div className="max-w-7xl mx-auto px-4 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
        <div className="flex items-center gap-2">
          <Radio className="w-3.5 h-3.5 text-turf-500" />
          <span className="text-slate-300 font-semibold">Krikbuzz Live</span>
          <span>• Real-Time Cricket Match Centre with AI</span>
        </div>
        <div className="flex items-center gap-4">
          <Link to="/matches/demo" className="hover:text-turf-400 transition-colors">
            Demo Match
          </Link>
          <Link to="/leaderboard" className="hover:text-turf-400 transition-colors">
            Leaderboard
          </Link>
          <span>React • Node • WebSockets • MongoDB • Groq AI</span>
        </div>
      </div>
    </footer>
  );
}
