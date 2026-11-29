import React, { useEffect } from 'react';
import { isSafeEmbedScriptSrc } from '../lib/chatWidget';

interface CustomChatWidgetInjectorProps {
  embedCode: string;
}

const INJECTED_CONTAINER_ATTR = 'data-payverify-chat-widget-container';
const INJECTED_NODE_ATTR = 'data-payverify-chat-widget-node';

/**
 * Injects Super Admin's saved Chat Widget embed code onto PUBLIC pages ONLY
 * (never mounted inside /admin or merchant dashboards).
 *
 * Parses the snippet via a detached <template>, recreates <script> tags so the browser
 * actually loads/executes external widget scripts (blocking unsafe javascript:/data: src),
 * and cleanly tears down every injected node on unmount or code change.
 */
export const CustomChatWidgetInjector: React.FC<CustomChatWidgetInjectorProps> = ({
  embedCode,
}) => {
  useEffect(() => {
    const trimmed = (embedCode || '').trim();
    if (!trimmed || typeof document === 'undefined') return;

    const container = document.createElement('div');
    container.setAttribute(INJECTED_CONTAINER_ATTR, '1');
    const createdNodes: Node[] = [];

    const template = document.createElement('template');
    template.innerHTML = trimmed;

    const nodes = Array.from(template.content.childNodes);
    for (const node of nodes) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el.tagName.toLowerCase() === 'script') {
          const rawSrc = el.getAttribute('src');
          if (rawSrc !== null && !isSafeEmbedScriptSrc(rawSrc)) {
            continue;
          }
          const scriptEl = document.createElement('script');
          for (const attr of Array.from(el.attributes)) {
            if (attr.name.toLowerCase() === 'src' && !isSafeEmbedScriptSrc(attr.value)) {
              continue;
            }
            scriptEl.setAttribute(attr.name, attr.value);
          }
          if (!rawSrc && el.textContent) {
            scriptEl.textContent = el.textContent;
          }
          scriptEl.setAttribute(INJECTED_NODE_ATTR, '1');
          container.appendChild(scriptEl);
          createdNodes.push(scriptEl);
          continue;
        }
        const clone = el.cloneNode(true) as HTMLElement;
        clone.setAttribute(INJECTED_NODE_ATTR, '1');
        container.appendChild(clone);
        createdNodes.push(clone);
      }
    }

    if (createdNodes.length > 0) {
      document.body.appendChild(container);
    }

    return () => {
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
      // Clean up any detached widget root elements if the script appended them directly to body
      document
        .querySelectorAll(`[${INJECTED_NODE_ATTR}="1"]`)
        .forEach((n) => n.parentNode?.removeChild(n));
    };
  }, [embedCode]);

  return null;
};
