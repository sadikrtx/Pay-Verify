import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { mapPlatformConfig } from '../lib/storeMappers';
import { resolvePublicChatWidgetRenderState } from '../lib/chatWidget';
import { CustomChatWidgetInjector } from './CustomChatWidgetInjector';
import type { ChatWidgetConfig } from '../types/payment';

/**
 * Lightweight, fail-silent public Chat Widget loader for hosted customer payment pages (/pay/:sessionId).
 * Reads ONLY the public `payPlatform/config` document's `chatWidget` setting once so
 * turning on an embed widget in Super Admin applies site-wide (landing + payment pages)
 * without touching payment polling or breaking if Firestore is unavailable.
 */
export const PublicPaymentPageWidgetMount: React.FC = () => {
  const [chatWidget, setChatWidget] = useState<ChatWidgetConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getDoc(doc(db, 'payPlatform', 'config'))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const mapped = mapPlatformConfig(snap.data() as Record<string, unknown>);
        setChatWidget(mapped.chatWidget);
      })
      .catch(() => {
        // Payment page must never fail or show errors if widget config cannot be fetched
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const renderState = resolvePublicChatWidgetRenderState({
    chatWidget,
    isPublicPage: false,
    isPaymentPage: true,
    isDashboardOrAdmin: false,
  });

  if (renderState.mode !== 'custom_embed') return null;

  return <CustomChatWidgetInjector embedCode={renderState.embedCode} />;
};
