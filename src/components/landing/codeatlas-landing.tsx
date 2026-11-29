import Link from "next/link";
import {
  ArrowRight,
  Blocks,
  Code2,
  FileCode2,
  Folder,
  GitBranch,
  Layers,
  Network,
  Sparkles,
} from "lucide-react";
import { RepositoryEntry } from "./repository-entry";
import styles from "./landing.module.css";

function ArchitecturePreview() {
  return (
    <section
      className={styles.preview}
      aria-label="Illustrative architecture map"
    >
      <div className={styles.previewTop}>
        <span>
          <span className={styles.statusDot} /> Architecture overview
        </span>
        <span>ILLUSTRATION</span>
      </div>
      <div className={styles.previewBody}>
        <div className={styles.previewExplorer} aria-hidden="true">
          <span className={styles.previewEyebrow}>EXPLORER</span>
          <span>
            <Folder size={14} /> storefront
          </span>
          <span className={styles.previewFile}>
            <FileCode2 size={13} /> page.tsx
          </span>
          <span className={styles.previewActive}>
            <Folder size={14} /> services
          </span>
          <span className={styles.previewFile}>
            <FileCode2 size={13} /> orders.ts
          </span>
          <span>
            <Folder size={14} /> data
          </span>
        </div>
        <div className={styles.previewCanvas}>
          <svg
            className={styles.previewConnections}
            viewBox="0 0 660 330"
            fill="none"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d="M210 100H285Q300 100 300 115V220Q300 235 315 235H355" />
            <path d="M210 100H355" />
            <path d="M505 100H555V235H505" />
          </svg>
          <div className={`${styles.previewNode} ${styles.frontendNode}`}>
            <span>
              <Layers size={15} /> MODULE
            </span>
            <strong>Storefront</strong>
            <code>src/app</code>
          </div>
          <div className={`${styles.previewNode} ${styles.serviceNode}`}>
            <span>
              <Blocks size={15} /> MODULE
            </span>
            <strong>Order service</strong>
            <code>src/services/orders.ts</code>
          </div>
          <div className={`${styles.previewNode} ${styles.dataNode}`}>
            <span>
              <Code2 size={15} /> FILE
            </span>
            <strong>Repository</strong>
            <code>src/data/repository.ts</code>
          </div>
          <span className={styles.previewRelation}>depends on</span>
          <span className={styles.previewCaption}>
            Follow a connection. Find the context.
          </span>
        </div>
      </div>
      <div className={styles.previewBottom}>
        <span>
          <GitBranch size={13} /> Architecture, connected.
        </span>
        <span>Illustration only · explore the interactive demo</span>
      </div>
    </section>
  );
}

export function CodeAtlasLanding() {
  return (
    <div className={styles.landing}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand} aria-label="CodeAtlas home">
          <span className={styles.brandMark}>
            <Blocks size={20} />
          </span>
          CodeAtlas
        </Link>
        <nav aria-label="Main navigation">
          <a href="#capabilities" className={styles.capabilitiesLink}>
            Capabilities
          </a>
          <Link href="/workspace" className={styles.navCta}>
            Open workspace <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </nav>
      </header>
      <main>
        <section className={styles.hero}>
          <p className={styles.eyebrow}>
            <span /> A MAP FOR YOUR CODEBASE
          </p>
          <h1>
            Less searching.
            <br />
            <span>More understanding.</span>
          </h1>
          <p className={styles.intro}>
            Turn a GitHub repository into an interactive architecture map.
            Explore the parts, follow their connections, and see how your code
            fits together.
          </p>
          <RepositoryEntry />
          <p className={styles.demoLink}>
            Just looking around?{" "}
            <Link href="/workspace">
              Explore the demo <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </p>
        </section>
        <ArchitecturePreview />
        <section id="capabilities" className={styles.capabilities}>
          <div className={styles.sectionHeading}>
            <p className={styles.eyebrow}>CONTEXT BEFORE CODE</p>
            <h2>
              The big picture.
              <br />
              The details that matter.
            </h2>
          </div>
          <div className={styles.featureGrid}>
            <article>
              <Network size={22} strokeWidth={1.5} />
              <h3>See the architecture</h3>
              <p>
                Navigate an interactive map of modules and files. Zoom out for
                the overview, select a node for its context.
              </p>
            </article>
            <article>
              <GitBranch size={22} strokeWidth={1.5} />
              <h3>Explore dependencies</h3>
              <p>
                Highlight connected components, follow relationships, and open
                the source paths behind the map.
              </p>
            </article>
            <article>
              <Sparkles size={22} strokeWidth={1.5} />
              <h3>Understand with AI</h3>
              <p>
                AI-generated descriptions explain responsibilities and
                architectural relationships, with source references where
                available.
              </p>
            </article>
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <span>
          CodeAtlas <span className={styles.footerDivider}>/</span> Codebase
          intelligence, in context.
        </span>
        <span>Built for curious developers.</span>
      </footer>
    </div>
  );
}
