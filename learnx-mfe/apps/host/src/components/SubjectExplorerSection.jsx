import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Code2,
  FileCode,
  Terminal,
  Database,
  Layers,
  GitBranch,
  Layout,
  BookOpen,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import { subjectService } from '@shared/services/subjectService.js';

// Realistic fallback subjects matching target dataset in case API is temporarily unavailable
const FALLBACK_SUBJECTS = [
  {
    id: '1',
    name: 'Java Programming',
    description: 'Build a durable foundation in object-oriented Java.',
    difficulty: 'Beginner',
    topicsCount: 6,
    theme: 'theme-java',
    category: 'languages',
    icon: Code2,
  },
  {
    id: '2',
    name: 'JavaScript',
    description: 'Build front-end logic with modern JavaScript fundamentals.',
    difficulty: 'Beginner',
    topicsCount: 6,
    theme: 'theme-javascript',
    category: 'languages',
    icon: FileCode,
  },
  {
    id: '3',
    name: 'Python Programming',
    description: 'Learn Python fundamentals, collections, OOP and practical scripting.',
    difficulty: 'Beginner',
    topicsCount: 6,
    theme: 'theme-python',
    category: 'languages',
    icon: Terminal,
  },
  {
    id: '4',
    name: 'SQL & Databases',
    description: 'Query, model and manage relational data with SQL.',
    difficulty: 'Beginner',
    topicsCount: 6,
    theme: 'theme-sql',
    category: 'data',
    icon: Database,
  },
  {
    id: '5',
    name: 'React',
    description: 'Build component-based user interfaces with modern React.',
    difficulty: 'Intermediate',
    topicsCount: 6,
    theme: 'theme-react',
    category: 'web',
    icon: Layers,
  },
  {
    id: '6',
    name: 'Data Structures & Algorithms',
    description: 'Build problem-solving skills with core data structures and algorithms.',
    difficulty: 'Intermediate',
    topicsCount: 6,
    theme: 'theme-dsa',
    category: 'data',
    icon: Sparkles,
  },
  {
    id: '7',
    name: 'HTML & CSS',
    description: 'Build accessible, structured and responsive web pages.',
    difficulty: 'Beginner',
    topicsCount: 6,
    theme: 'theme-html',
    category: 'web',
    icon: Layout,
  },
  {
    id: '8',
    name: 'Git & GitHub',
    description: 'Version control, branching and collaborative development workflows.',
    difficulty: 'Beginner',
    topicsCount: 6,
    theme: 'theme-git',
    category: 'data',
    icon: GitBranch,
  },
];

function getSubjectVisualMeta(name = '') {
  const lower = name.toLowerCase();
  if (lower.includes('java') && !lower.includes('script')) {
    return { theme: 'theme-java', category: 'languages', icon: Code2 };
  }
  if (lower.includes('script')) {
    return { theme: 'theme-javascript', category: 'languages', icon: FileCode };
  }
  if (lower.includes('python')) {
    return { theme: 'theme-python', category: 'languages', icon: Terminal };
  }
  if (lower.includes('sql') || lower.includes('database')) {
    return { theme: 'theme-sql', category: 'data', icon: Database };
  }
  if (lower.includes('react')) {
    return { theme: 'theme-react', category: 'web', icon: Layers };
  }
  if (lower.includes('structure') || lower.includes('algorithm') || lower.includes('dsa')) {
    return { theme: 'theme-dsa', category: 'data', icon: Sparkles };
  }
  if (lower.includes('html') || lower.includes('css')) {
    return { theme: 'theme-html', category: 'web', icon: Layout };
  }
  if (lower.includes('git')) {
    return { theme: 'theme-git', category: 'data', icon: GitBranch };
  }
  return { theme: 'theme-java', category: 'languages', icon: Code2 };
}

export function SubjectExplorerSection() {
  const [subjects, setSubjects] = useState(FALLBACK_SUBJECTS);
  const [activeFilter, setActiveFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState('');
  const [usingLiveCatalog, setUsingLiveCatalog] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function fetchSubjects() {
      try {
        const trimmed = searchQuery.trim();
        const result = (trimmed || difficultyFilter)
          ? await subjectService.search(
              { q: trimmed, difficulty: difficultyFilter },
              { suppressUnauthorizedEvent: true },
            )
          : { items: await subjectService.getAll({ suppressUnauthorizedEvent: true }) };

        const apiSubjects = result?.items;
        if (isMounted && Array.isArray(apiSubjects)) {
          if (apiSubjects.length > 0 || trimmed || difficultyFilter) {
            const enriched = apiSubjects.map((s) => {
              const meta = getSubjectVisualMeta(s.name);
              return {
                ...s,
                topicsCount: s.topicsCount || 6,
                theme: meta.theme,
                category: meta.category,
                icon: meta.icon,
              };
            });
            setSubjects(enriched);
            setUsingLiveCatalog(true);
          }
        }
      } catch {
        // Keeps fallback when backend is unreachable
      }
    }

    const timer = window.setTimeout(fetchSubjects, searchQuery.trim() ? 150 : 0);

    return () => {
      isMounted = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, difficultyFilter]);

  const filteredSubjects = useMemo(() => {
    return subjects.filter((s) => {
      const matchesCategory = activeFilter === 'all' || s.category === activeFilter;
      if (usingLiveCatalog) return matchesCategory;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch = !q
        || s.name?.toLowerCase().includes(q)
        || s.description?.toLowerCase().includes(q);
      const matchesDifficulty = !difficultyFilter || s.difficulty === difficultyFilter;
      return matchesCategory && matchesSearch && matchesDifficulty;
    });
  }, [subjects, activeFilter, usingLiveCatalog, searchQuery, difficultyFilter]);

  return (
    <section className="lx-subjects-section" id="subjects">
      <div className="lx-container">
        <div className="lx-section-header">
          <span className="lx-section-eyebrow">Curriculum Directory</span>
          <h2 className="lx-section-title">Explore Subjects</h2>
          <p className="lx-section-subtitle">
            Dive into core technical domains with structured learning paths, curated resources, and topic-level mastery quizzes.
          </p>
        </div>

        {/* Catalog Search & Difficulty Filter */}
        <div className="toolbar" style={{ marginBottom: 18, gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
          <input
            type="search"
            aria-label="Search public courses"
            placeholder="Search courses..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ maxWidth: 320, width: '100%' }}
          />
          <select
            aria-label="Filter public courses by difficulty"
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value)}
          >
            <option value="">All difficulties</option>
            <option value="Beginner">Beginner</option>
            <option value="Intermediate">Intermediate</option>
            <option value="Advanced">Advanced</option>
          </select>
        </div>

        {/* Category Filters */}
        <div className="lx-filter-tabs" role="tablist" aria-label="Subject filter tabs">
          <button
            type="button"
            className={`lx-filter-tab ${activeFilter === 'all' ? 'active' : ''}`}
            onClick={() => setActiveFilter('all')}
          >
            All Tracks ({subjects.length})
          </button>
          <button
            type="button"
            className={`lx-filter-tab ${activeFilter === 'languages' ? 'active' : ''}`}
            onClick={() => setActiveFilter('languages')}
          >
            Core Languages
          </button>
          <button
            type="button"
            className={`lx-filter-tab ${activeFilter === 'web' ? 'active' : ''}`}
            onClick={() => setActiveFilter('web')}
          >
            Web & Frontend
          </button>
          <button
            type="button"
            className={`lx-filter-tab ${activeFilter === 'data' ? 'active' : ''}`}
            onClick={() => setActiveFilter('data')}
          >
            Data & Systems
          </button>
        </div>

        {/* Subjects Grid */}
        {filteredSubjects.length === 0 ? (
          <p className="muted" style={{ textAlign: 'center', marginTop: 20 }}>
            No matching courses found for your current search or difficulty filter.
          </p>
        ) : (
        <div className="lx-subjects-grid">
          {filteredSubjects.map((subject) => {
            const Icon = subject.icon || Code2;
            const linkTarget = usingLiveCatalog && subject.id
              ? `/subjects/${encodeURIComponent(subject.id)}`
              : '/student';

            return (
              <Link
                key={subject.id || subject.name}
                to={linkTarget}
                className={`lx-subject-card ${subject.theme || 'theme-java'}`}
              >
                <div className="lx-subject-accent-bar" />

                <div>
                  <div className="lx-subject-top">
                    <div className="lx-subject-logo">
                      <Icon size={22} />
                    </div>
                    <span className="lx-subject-badge">{subject.difficulty || 'Beginner'}</span>
                  </div>

                  <h3 className="lx-subject-title">{subject.name}</h3>
                  <p className="lx-subject-desc">{subject.description}</p>
                </div>

                <div>
                  <div className="lx-subject-meta">
                    <div className="lx-meta-item">
                      <BookOpen size={14} />
                      <span>{subject.topicsCount || 6} Topics</span>
                    </div>
                  </div>

                  <div className="lx-subject-action">
                    <span>Start Learning</span>
                    <ArrowRight size={16} />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
        )}
      </div>
    </section>
  );
}
