import styles from './article-table-of-contents.module.css'

export type ArticleChapter = readonly [id: string, label: string]

type ArticleTableOfContentsProps = {
  chapters: readonly ArticleChapter[]
  mobile?: boolean
}

export function ArticleTableOfContents({ chapters, mobile = false }: ArticleTableOfContentsProps) {
  if (mobile) {
    return (
      <details className={styles.mobile}>
        <summary>文章目录</summary>
        <nav aria-label="文章目录">
          <ul>
            {chapters.map(([id, label]) => (
              <li key={id}>
                <a href={'#' + id}>{label}</a>
              </li>
            ))}
          </ul>
        </nav>
      </details>
    )
  }

  return (
    <aside className={styles.desktop} aria-label="文章目录">
      <p>文章目录</p>
      <nav>
        <ul>
          {chapters.map(([id, label]) => (
            <li key={id}>
              <a href={'#' + id}>{label}</a>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  )
}
