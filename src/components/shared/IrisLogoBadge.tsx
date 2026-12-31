import React from 'react';

interface IrisLogoBadgeProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizeMap = {
  xs: 'w-7 h-7 rounded-lg p-0.5',
  sm: 'w-9 h-9 rounded-xl p-1',
  md: 'w-10 h-10 rounded-xl p-1',
  lg: 'w-14 h-14 rounded-2xl p-1.5',
  xl: 'w-16 h-16 rounded-2xl p-1.5'
};

export const IrisLogoBadge: React.FC<IrisLogoBadgeProps> = ({
  size = 'md',
  className = ''
}) => {
  return (
    <div
      className={`bg-white shadow-sm ring-1 ring-black/10 dark:ring-white/20 flex items-center justify-center overflow-hidden shrink-0 ${sizeMap[size]} ${className}`}
    >
      <img
        src="/logo-iris-barber.png"
        alt="Iris Barber"
        className="w-full h-full object-contain select-none"
        draggable={false}
      />
    </div>
  );
};
