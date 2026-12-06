/* 端到端冒烟测试：用假数据挡住 GitHub 请求，免受限流影响 */
import { test, expect } from '@playwright/test';

function fakeIssue(n, extra) {
  return Object.assign({
    number: n,
    title: '测试报告 ' + n,
    state: 'open',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    comments: 0,
    labels: [],
    body: '### 🐞 Bug 描述\n\n测试\n\n### 📊 问题信息\n\n- **问题类型**：界面显示\n- **严重程度**：一般\n- **运行环境**：手机浏览器\n\n- **昵称**：Tester'
  }, extra || {});
}

test.beforeEach(async ({ page }) => {
  await page.route('https://api.github.com/**', async (route) => {
    const url = route.request().url();
    if (/\/issues\/\d+$/.test(url)) {
      return route.fulfill({ json: fakeIssue(1) });
    }
    if (/\/comments/.test(url)) return route.fulfill({ json: [] });
    return route.fulfill({ json: Array.from({ length: 28 }, (_, i) => fakeIssue(i + 1)) });
  });
  await page.goto('/index.html');
  /* 等列表真正渲染出来，避免在慢一点的 CI 上抢跑 */
  await page.waitForSelector('#issuesContainer .issue-item');
});

test('页面能打开，列表分页显示「显示更多」', async ({ page }) => {
  await expect(page).toHaveTitle(/微信twu/);
  await expect(page.locator('#issuesContainer .issue-item')).toHaveCount(20);
  await expect(page.locator('#loadMoreBtn')).toContainText('显示更多');
  await page.locator('#loadMoreBtn').click();
  await expect(page.locator('#issuesContainer .issue-item')).toHaveCount(28);
  await expect(page.locator('#loadMoreBtn')).toHaveCount(0);
});

test('快捷键 / 聚焦搜索框，↑↓ 移动焦点', async ({ page }) => {
  /* 先点标题这种非输入区域，确保焦点不在输入框里（否则 / 会被当成打字） */
  await page.locator('.issues-header h2').click();
  await page.keyboard.press('/');
  await expect(page.locator('#searchInput')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.locator('#searchInput').blur();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#issuesContainer .issue-item').first()).toBeFocused();
});

test('搜索会过滤并且徽标显示「筛出 / 总数」', async ({ page }) => {
  await page.locator('#searchInput').fill('测试报告 1');
  await expect(page.locator('#issueCount')).toHaveClass(/is-filtered/);
  await expect(page.locator('#issueCount')).toContainText('/');
});

test('「我提交的」按正文昵称匹配', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('wechat_twu_my_nicknames', JSON.stringify(['Tester']));
  });
  await page.locator('#quickChips .chip[data-chip="mine"]').click();
  await expect(page.locator('#issuesContainer .issue-item').first()).toBeVisible();
  await expect(page.locator('#issueCount')).toContainText('28');
});

test('提交前预览能渲染 Markdown', async ({ page }) => {
  await page.locator('#bugTitle').fill('输入框被键盘挡住');
  await page.locator('#bugDescription').fill('手机上点输入框，整个界面被顶出屏幕');
  await page.locator('#previewBtn').click();
  await expect(page.locator('#previewPanel')).toBeVisible();
  await expect(page.locator('#previewTitle')).toContainText('输入框被键盘挡住');
  await expect(page.locator('#previewBody')).toContainText('复现步骤');
});

test('标题太短会给出体检提示', async ({ page }) => {
  await page.locator('#bugTitle').fill('卡');
  await expect(page.locator('#titleHealth')).toContainText('标题有点短');
});

test('深链 ?issue=N 直接打开报告弹窗', async ({ page }) => {
  /* 用深链打开弹窗：不依赖列表在视口里的位置，矮屏 CI 上更稳 */
  await page.goto('/index.html?issue=3');
  await expect(page.locator('#issueModal')).toHaveClass(/active/);
  await expect(page.locator('#modalTitle')).not.toHaveText('加载中…');
  await expect(page.locator('#modalBody')).toContainText('Bug 描述');
});
