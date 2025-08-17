import { chromium } from 'playwright';
import fs from 'fs/promises';
import fsSync from 'fs';

const BATCH_SIZE = 1000;
const CONCURRENCY_LIMIT = 10;
const MAX_RETRIES = 2;
const SLEEP_MIN = 100;
const SLEEP_MAX = 500;
const randomSuffix = Math.random().toString(36).substring(2, 10);
const RESULT_FILE = `results_${randomSuffix}.json`;
const LOG_FILE = 'crawler.log';

interface DomainResult {
  domain: string;
  title?: string;
  error?: string;
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function log(message: string) {
  const timestamp = new Date().toISOString();
  await fs.appendFile(LOG_FILE, `[${timestamp}] ${message}\n`, 'utf-8');
}

async function analyzeDomain(domain: string, attempt = 0): Promise<DomainResult> {
  try {
    const browser = await chromium.launch();
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto(domain, { waitUntil: 'domcontentloaded', timeout: 30000 });

    const techInfo = await page.evaluate(() => ({
      title: (document as any).title
    }));

    await browser.close();

    await log(`SUCCESS: ${domain}`);
    return { domain, ...techInfo };
  } catch (err: any) {
    if (attempt < MAX_RETRIES) {
      await log(`RETRY ${attempt + 1}: ${domain} - ${err.message}`);
      await sleep(500);
      return analyzeDomain(domain, attempt + 1);
    } else {
      await log(`FAIL: ${domain} - ${err.message}`);
      return { domain, error: err.message };
    }
  }
}

async function processBatch(batchDomains: string[]) {
  let index = 0;
  const results: DomainResult[] = [];

  async function worker() {
    while (index < batchDomains.length) {
      const current = batchDomains[index];
      index++;
      const result = await analyzeDomain(current);
      results.push(result);

      const delay = Math.random() * (SLEEP_MAX - SLEEP_MIN) + SLEEP_MIN;
      await sleep(delay);
    }
  }

  const workers = [];
  for (let i = 0; i < CONCURRENCY_LIMIT; i++) {
    workers.push(worker());
  }

  await Promise.all(workers);
  return results;
}

async function runCrawler(domains: string[]) {
  // 初始化结果文件和日志
  if (!fsSync.existsSync(RESULT_FILE)) {
    await fs.writeFile(RESULT_FILE, '[]', 'utf-8');
  }
  if (!fsSync.existsSync(LOG_FILE)) {
    await fs.writeFile(LOG_FILE, '', 'utf-8');
  }

  // 读取已完成域名，避免重复处理
  const existingData: DomainResult[] = JSON.parse(await fs.readFile(RESULT_FILE, 'utf-8'));
  const processedDomains = new Set(existingData.map(d => d.domain));
  const remainingDomains = domains.filter(d => !processedDomains.has(d));

  console.log(`Total remaining domains: ${remainingDomains.length}`);
  await log(`Starting crawl. Remaining domains: ${remainingDomains.length}`);

  const totalBatches = Math.ceil(remainingDomains.length / BATCH_SIZE);

  for (let i = 0; i < totalBatches; i++) {
    const batch = remainingDomains.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
    console.log(`Processing batch ${i + 1} / ${totalBatches} (${batch.length} domains)`);
    await log(`Processing batch ${i + 1} / ${totalBatches} (${batch.length} domains)`);

    const batchResults = await processBatch(batch);

    const currentResults: DomainResult[] = JSON.parse(await fs.readFile(RESULT_FILE, 'utf-8'));
    const updatedResults = currentResults.concat(batchResults);
    await fs.writeFile(RESULT_FILE, JSON.stringify(updatedResults, null, 2), 'utf-8');

    await log(`Batch ${i + 1} completed, results appended to ${RESULT_FILE}`);
  }

  console.log('All batches completed.');
  await log('All batches completed.');
}

async function loadDomains(): Promise<string[]> {
  const data = await fs.readFile('./test-data/domain.json', 'utf-8');
  return JSON.parse(data) as string[];
}


async function main() {
  const domains = await loadDomains();
  await runCrawler(domains);
}

main();
