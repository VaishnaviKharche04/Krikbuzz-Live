import React from 'react';

export function MatchCardSkeleton() {
  return (
    <div className="card-surface p-5 animate-pulse space-y-4">
      <div className="flex justify-between items-center">
        <div className="h-4 w-28 rounded bg-pitch-800" />
        <div className="h-5 w-16 rounded-full bg-pitch-800" />
      </div>
      <div className="space-y-3">
        <div className="flex justify-between">
          <div className="h-5 w-36 rounded bg-pitch-800" />
          <div className="h-5 w-20 rounded bg-pitch-800" />
        </div>
        <div className="flex justify-between">
          <div className="h-5 w-40 rounded bg-pitch-800" />
          <div className="h-5 w-16 rounded bg-pitch-800" />
        </div>
      </div>
      <div className="h-8 w-full rounded bg-pitch-800" />
    </div>
  );
}

export function MatchCentreSkeleton() {
  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6 animate-pulse">
      <div className="card-surface p-6 space-y-4">
        <div className="flex justify-between">
          <div className="h-5 w-48 rounded bg-pitch-800" />
          <div className="h-6 w-24 rounded-full bg-pitch-800" />
        </div>
        <div className="h-12 w-72 rounded bg-pitch-800" />
        <div className="flex gap-2">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-8 w-8 rounded-full bg-pitch-800" />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 card-surface h-96" />
        <div className="card-surface h-96" />
      </div>
    </div>
  );
}
