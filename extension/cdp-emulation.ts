import { parseMediaBreakpoints } from "../shared/viewports";
import type { ViewportRequest } from "../shared/viewports";

interface CDPSession {
  send(method: string, params?: object): Promise<any>;
  detach(): Promise<void>;
}

interface DeviceMetrics {
  width: number;
  height: number;
  deviceScaleFactor: number;
  mobile: boolean;
  fitWindow: boolean;
  screenWidth?: number;
  screenHeight?: number;
  positionX?: number;
  positionY?: number;
  dontSetVisibleSize?: boolean;
  screenOrientation?: { angle: number; type: string };
}

export class CDPEmulation {
  private cdpSession: CDPSession | null = null;
  private tabId: number;
  private originalMetrics: DeviceMetrics | null = null;
  private isActive = false;
  private attached = false;

  constructor(tabId: number) {
    this.tabId = tabId;
  }

  async attach(): Promise<void> {
    if (this.isActive) return;

    try {
      // @ts-ignore - Chrome extension API
      const targetsResult = await chrome.debugger.getTargets({ tabId: this.tabId });
      const targets = targetsResult || [];
      if (!targets.length) throw new Error("No debug target found for tab");

      // @ts-ignore
      await chrome.debugger.attach({ tabId: this.tabId }, "1.3");

      // @ts-ignore
      this.cdpSession = {
        send: (method: string, params?: object) => chrome.debugger.sendCommand({ tabId: this.tabId }, method, params),
        detach: () => chrome.debugger.detach({ tabId: this.tabId }),
      };

      // Enable emulation domain - clear any existing override first
      await this.cdpSession.send("Emulation.setDeviceMetricsOverride", {
        mobile: false,
        width: 0,
        height: 0,
        deviceScaleFactor: 0,
        fitWindow: false,
      });

      this.isActive = true;
      this.attached = true;
    } catch (error) {
      await this.cleanup();
      throw error;
    }
  }

  async emulateViewport(viewport: ViewportRequest): Promise<void> {
    if (!this.isActive || !this.cdpSession) {
      throw new Error("CDP emulation not active. Call attach() first.");
    }

    const isMobile = viewport.width <= 768;
    const deviceScaleFactor = viewport.width <= 390 ? 2 : 1;

    const metrics: DeviceMetrics = {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor,
      mobile: isMobile,
      fitWindow: false,
      screenWidth: viewport.width,
      screenHeight: viewport.height,
    };

    await this.cdpSession.send("Emulation.setDeviceMetricsOverride", metrics);

    // Wait for layout to stabilize
    await new Promise(r => setTimeout(r, 200));
  }

  async captureScreenshot(): Promise<string> {
    if (!this.cdpSession) throw new Error("No CDP session");
    const result = await this.cdpSession.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
    });
    return result.data;
  }

  async getLayoutMetrics(): Promise<{
    width: number;
    height: number;
    devicePixelRatio: number;
    contentWidth: number;
    contentHeight: number;
  }> {
    if (!this.cdpSession) throw new Error("No CDP session");

    const result = await this.cdpSession.send("Runtime.evaluate", {
      expression: `
        ({
          width: window.innerWidth,
          height: window.innerHeight,
          devicePixelRatio: window.devicePixelRatio,
          contentWidth: document.documentElement.scrollWidth,
          contentHeight: document.documentElement.scrollHeight,
        })
      `,
      returnByValue: true,
    });

    return result.result.value;
  }

  async getComputedStyles(selector: string): Promise<Record<string, string>> {
    if (!this.cdpSession) throw new Error("No CDP session");

    const result = await this.cdpSession.send("Runtime.evaluate", {
      expression: `
        (() => {
          const el = document.querySelector('${selector}');
          if (!el) return null;
          const styles = getComputedStyle(el);
          const result = {};
          for (let i = 0; i < styles.length; i++) {
            result[styles[i]] = styles.getPropertyValue(styles[i]);
          }
          return result;
        })()
      `,
      returnByValue: true,
    });

    return result.result.value || {};
  }

  async restore(): Promise<void> {
    if (!this.isActive) return;

    try {
      if (this.cdpSession) {
        // Clear emulation override
        await this.cdpSession.send("Emulation.setDeviceMetricsOverride", {
          mobile: false,
          width: 0,
          height: 0,
          deviceScaleFactor: 0,
          fitWindow: true,
        });
      }
    } finally {
      await this.cleanup();
    }
  }

  private async cleanup(): Promise<void> {
    if (this.cdpSession) {
      try {
        // Clear any emulation override before detaching
        await this.cdpSession.send("Emulation.setDeviceMetricsOverride", {
          mobile: false,
          width: 0,
          height: 0,
          deviceScaleFactor: 0,
          fitWindow: true,
        });
      } catch {
        // Ignore errors clearing emulation
      }
      try {
        await this.cdpSession.detach();
      } catch {
        // Ignore detach errors
      }
      this.cdpSession = null;
    }
    this.isActive = false;
    this.attached = false;
  }
}

export async function discoverBreakpointsCDP(tabId: number): Promise<number[]> {
  const emulation = new CDPEmulation(tabId);
  try {
    await emulation.attach();
    // We could query CSS media rules via CDP here
    // For now, return the standard breakpoints as fallback
    return parseMediaBreakpoints([]);
  } finally {
    await emulation.restore();
  }
}

export interface CDPCaptureResult {
  viewport: ViewportRequest;
  screenshot: string;
  metrics: {
    width: number;
    height: number;
    devicePixelRatio: number;
    contentWidth: number;
    contentHeight: number;
  };
}

export async function captureResponsiveViewsCDP(
  tabId: number,
  viewports: ViewportRequest[],
  onProgress?: (viewport: ViewportRequest, index: number, total: number) => void
): Promise<CDPCaptureResult[]> {
  const emulation = new CDPEmulation(tabId);
  const results: Array<{ viewport: ViewportRequest; screenshot: string; metrics: any }> = [];

  try {
    await emulation.attach();

    for (let i = 0; i < viewports.length; i++) {
      const viewport = viewports[i];
      onProgress?.(viewport, i, viewports.length);

      await emulation.emulateViewport(viewport);
      const screenshot = await emulation.captureScreenshot();
      const metrics = await emulation.getLayoutMetrics();

      results.push({ viewport, screenshot, metrics });
    }
  } finally {
    await emulation.restore();
  }

  return results;
}