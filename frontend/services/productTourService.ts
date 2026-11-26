import { driver, DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';
import '../styles/driver-theme.css';

export const COMMANDER_TOUR_STORAGE_KEY = 'commander_tour_completed';

export function hasCompletedCommanderTour(): boolean {
  try {
    return localStorage.getItem(COMMANDER_TOUR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markCommanderTourCompleted(): void {
  try {
    localStorage.setItem(COMMANDER_TOUR_STORAGE_KEY, 'true');
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function startCommanderTour(options?: { onPrepareDeckTab?: () => void }): void {
  options?.onPrepareDeckTab?.();

  const steps: DriveStep[] = [
    {
      element: '[data-tour="import-deck"]',
      onHighlightStarted: () => {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      },
      popover: {
        title: '1. Importar Mazo',
        description:
          'Carga rápidamente tu lista desde ManaBox, Moxfield, Archidekt o texto plano. Reconoce expansiones, números de colección y secciones de // Sideboard.',
        side: 'bottom',
        align: 'end'
      }
    },
    {
      element: '[data-tour="deck-workspace"]',
      onHighlightStarted: () => {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      },
      popover: {
        title: '2. Comandante y Lista del Mazo',
        description:
          'Aquí ves tu comandante, identidad de color, conteo de cartas y estrategia. Justo debajo tienes la lista por categoría y la pestaña de curva de maná y analíticas.',
        side: 'bottom',
        align: 'center'
      }
    },
    {
      element: '[data-tour="auto-balance-lands"]',
      onHighlightStarted: () => {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      },
      popover: {
        title: '3. Auto-Equilibrar Tierras',
        description:
          'Ajusta automáticamente tu base de maná calculando la proporción ideal de tierras básicas y duales según los pips de color de tu mazo.',
        side: 'bottom',
        align: 'end'
      }
    },
    {
      element: '[data-tour="recommendations-tab"]',
      popover: {
        title: '4. Recomendaciones EDHREC + Scryfall',
        description:
          'Explora sugerencias automáticas impulsadas por sinergia de EDHREC y precios reales de Scryfall, filtradas por identidad de color y tu presupuesto.',
        side: 'bottom',
        align: 'start'
      }
    },
    {
      element: '[data-tour="agent-chat"]',
      onHighlightStarted: () => {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      },
      popover: {
        title: '5. Chat con Urza IA',
        description:
          'Conversa con Urza para pedir combos, swaps puntuales, cartas de tu Sideboard o analizar cómo reforzar la estrategia de tu comandante.',
        side: 'left',
        align: 'center'
      }
    }
  ];

  const driverObj = driver({
    showProgress: true,
    progressText: '{{current}} de {{total}}',
    nextBtnText: 'Siguiente →',
    prevBtnText: '← Anterior',
    doneBtnText: '¡Finalizar!',
    allowClose: true,
    showButtons: ['next', 'previous', 'close'],
    popoverClass: 'commander-tour-popover',
    overlayColor: '#05070c',
    overlayOpacity: 0.78,
    stagePadding: 8,
    stageRadius: 12,
    smoothScroll: true,
    steps,
    onDestroyed: () => {
      markCommanderTourCompleted();
    }
  });

  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  driverObj.drive();
}
