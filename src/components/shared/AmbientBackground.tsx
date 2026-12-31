import React from 'react';

/**
 * Single global ambient background layer at root level (z-0).
 * Explicitly paints the theme base background (#09090B dark / #F4F4F7 light)
 * plus soft radial barber-pole orbs that fade completely to transparent before the edges.
 */
export const AmbientBackground: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none bg-[#F4F4F7] dark:bg-[#09090B] transition-colors duration-300"
    >
      {/* Top-left subtle Crimson barber-pole glow */}
      <div
        className="absolute -top-[18vh] -left-[18vw] w-[72vmax] h-[72vmax] rounded-full opacity-[0.14] dark:opacity-[0.16] blur-[120px]"
        style={{
          background:
            'radial-gradient(circle at center, rgba(225, 29, 72, 0.8) 0%, rgba(225, 29, 72, 0.22) 38%, transparent 70%)'
        }}
      />

      {/* Mid-right subtle Cobalt barber-pole glow */}
      <div
        className="absolute top-[22vh] -right-[20vw] w-[70vmax] h-[70vmax] rounded-full opacity-[0.13] dark:opacity-[0.16] blur-[120px]"
        style={{
          background:
            'radial-gradient(circle at center, rgba(37, 99, 235, 0.8) 0%, rgba(37, 99, 235, 0.2) 38%, transparent 70%)'
        }}
      />

      {/* Bottom-left soft silver ambient wash */}
      <div
        className="absolute -bottom-[20vh] left-[12vw] w-[62vmax] h-[62vmax] rounded-full opacity-[0.12] dark:opacity-[0.05] blur-[120px]"
        style={{
          background:
            'radial-gradient(circle at center, rgba(161, 161, 170, 0.65) 0%, rgba(161, 161, 170, 0.14) 40%, transparent 70%)'
        }}
      />
    </div>
  );
};
