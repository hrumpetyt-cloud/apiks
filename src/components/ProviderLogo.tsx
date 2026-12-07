import React from 'react';
import type { ProviderProtocol } from '../types/apiks';

export const ApiksBrandLogo: React.FC<{ size?: number }> = ({ size = 34 }) => (
  <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <path
      d="M20 3L36 33H27.5L20 18.5L12.5 33H4L20 3Z"
      fill="#FFD600"
    />
    <path
      d="M20 13.5L25.5 24.5H14.5L20 13.5Z"
      fill="#090909"
    />
    <rect x="14" y="27" width="12" height="3" rx="1.5" fill="#FFD600" />
  </svg>
);

export const ProviderLogo: React.FC<{ protocol: ProviderProtocol; size?: number }> = ({
  protocol,
  size = 18,
}) => {
  switch (protocol) {
    case 'gemini':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 2C12.5 7.5 16.5 11.5 22 12C16.5 12.5 12.5 16.5 12 22C11.5 16.5 7.5 12.5 2 12C7.5 11.5 11.5 7.5 12 2Z" fill="#FFD600" />
        </svg>
      );
    case 'openai':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" stroke="#FFFFFF" strokeWidth="1.6" strokeDasharray="4 2" />
          <circle cx="12" cy="12" r="3.2" stroke="#FFD600" strokeWidth="1.6" />
        </svg>
      );
    case 'anthropic':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 2V22M2 12H22M4.9 4.9L19.1 19.1M19.1 4.9L4.9 19.1" stroke="#FF8A4C" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'groq':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8" stroke="#FF5A36" strokeWidth="2.4" />
          <path d="M12 7V12L15.5 14" stroke="#FFD600" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'deepseek':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 13C4 8.5 8 5 13 5C17.5 5 20 8.5 20 12.5C20 16.5 16.5 19 12 19C8 19 5.5 16.8 4 13Z" fill="#3B82F6" />
          <circle cx="15" cy="11" r="1.5" fill="#FFFFFF" />
        </svg>
      );
    case 'mistral':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="4" width="4" height="16" fill="#FFD600" />
          <rect x="17" y="4" width="4" height="16" fill="#FF3030" />
          <rect x="7" y="8" width="4" height="4" fill="#FF8A00" />
          <rect x="13" y="8" width="4" height="4" fill="#FF8A00" />
          <rect x="10" y="12" width="4" height="4" fill="#FFD600" />
        </svg>
      );
    case 'openrouter':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 8H12L19 15M4 16H12L19 9" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
          <circle cx="19" cy="9" r="2" fill="#FFD600" />
          <circle cx="19" cy="15" r="2" fill="#FFD600" />
        </svg>
      );
    case 'xai':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 4L20 20M20 4L4 20" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'cohere':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="9" cy="9" r="4" fill="#35D96B" />
          <circle cx="15" cy="15" r="4" fill="#FFD600" />
        </svg>
      );
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="4" stroke="#9CA3AF" strokeWidth="2" />
          <path d="M9 9L15 15M15 9L9 15" stroke="#FF3030" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
  }
};
