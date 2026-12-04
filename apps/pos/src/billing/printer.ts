import {
  formatThermalReceipt,
  type ReceiptBusinessConfig,
  type SaleResponse,
} from '@jogylink/shared';

export interface ThermalPrinterDriver {
  printMonospaceText(text: string): Promise<void>;
}

class LocalSpoolPrinterDriver implements ThermalPrinterDriver {
  public lastPrintedReceipt: string | null = null;

  async printMonospaceText(text: string): Promise<void> {
    this.lastPrintedReceipt = text;
  }
}

let printerDriver: ThermalPrinterDriver = new LocalSpoolPrinterDriver();

/** Connect the native Sunmi / ESC-POS Bluetooth/built-in printer module here. */
export function setThermalPrinterDriver(driver: ThermalPrinterDriver): void {
  printerDriver = driver;
}

export async function printSingleCopySaleReceipt(
  sale: SaleResponse,
  config?: ReceiptBusinessConfig,
): Promise<string> {
  const formatted = formatThermalReceipt(sale, config);
  await printerDriver.printMonospaceText(formatted);
  return formatted;
}
