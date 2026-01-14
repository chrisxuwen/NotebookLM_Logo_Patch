
export enum AppStatus {
  IDLE = 'IDLE',
  LOADING_PDF = 'LOADING_PDF',
  API_KEY_REQUIRED = 'API_KEY_REQUIRED',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  ERROR = 'ERROR'
}

export interface ProcessingProgress {
  total: number;
  current: number;
  message: string;
}

export interface ProcessedPage {
  originalIndex: number;
  dataUrl: string;
}

declare global {
  /**
   * Interface for AI Studio global object to match existing platform types.
   * Defined inside declare global to ensure it correctly merges with platform declarations.
   */
  interface AIStudio {
    hasSelectedApiKey: () => Promise<boolean>;
    openSelectKey: () => Promise<void>;
  }

  interface Window {
    // PDF.js global library reference
    pdfjsLib: any;
    /**
     * Global aistudio property must match the platform-defined AIStudio type 
     * and modifiers.
     */
    // Fix: Added readonly modifier to resolve "identical modifiers" conflict with platform declarations
    readonly aistudio: AIStudio;
  }
}
