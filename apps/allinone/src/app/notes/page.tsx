import { ToolIcon } from '@/components/tool-icon';
import { listVaults, multiVault } from '@/lib/notes';
import { Notebook } from './notebook';
import './notes.css';

export const metadata = { title: '笔记' };

export default async function NotesPage({ searchParams }: { searchParams: Promise<{ file?: string; create?: string; vault?: string }> }) {
  const { file, create, vault } = await searchParams;
  if (!process.env.NOTES_DIR) return (
    <main className="notes-setup">
      <ToolIcon icon="notebook" />
      <h1>连接笔记仓库</h1>
      <p>将绿联 NAS 上保存原始 Markdown 文件的文件夹挂载到 AllInOne，就能在这里浏览、搜索和编辑。</p>
      <ol>
        <li>在 NAS 文件管理器里找到笔记仓库。请选择未加密的笔记目录，避免挂载整个共享盘。</li>
        <li>在容器中将该目录挂载为 <code>/notes</code>，并设置环境变量 <code>NOTES_DIR=/notes</code>。</li>
        <li>有多个同级笔记库时，挂载它们的专用父目录，并设置 <code>NOTES_MODE=multi</code>。</li>
        <li>重新创建容器。建议先只读挂载，核对正文与图片后再开放写入。</li>
      </ol>
      <p>笔记保留在原目录，请单独设置 NAS 快照或备份。</p>
    </main>
  );
  try {
    const multi = multiVault();
    const vaults = multi ? await listVaults() : [];
    if (multi && !vaults.length) return <main className="notes-setup"><h1>没有可读取的笔记库</h1><p>请检查 /notes 下的一级文件夹和容器用户的读取权限。</p></main>;
    if ((vault !== undefined && !vaults.some(v => v.name === vault)) || (multi && file && !vault)) {
      return <main className="notes-setup"><h1>请重新选择笔记库</h1><a className="ui-button" href="/notes">返回笔记目录</a></main>;
    }
    const selected = vault ?? (create === 'note' ? vaults.find(v => v.writable)?.name : undefined) ?? vaults[0]?.name ?? '';
    return <Notebook key={JSON.stringify([selected, create, file])} vault={selected} vaults={vaults}
      initialFile={typeof file === 'string' ? file : ''} create={create === 'note'} />;
  } catch {
    return <main className="notes-setup"><h1>无法读取笔记库</h1><p>请检查 NOTES_MODE、目录挂载和读取权限。</p></main>;
  }
}
