import { useState, useEffect } from 'react';
import { BookOpen, Layers, FileCode, Award } from 'lucide-react';
import { subjectService } from '@shared/services/subjectService.js';

export function StatsSection() {
  const [stats, setStats] = useState({
    subjects: 8,
    topics: 48,
    resources: 144,
    questions: 240,
  });

  useEffect(() => {
    let isMounted = true;

    async function loadStats() {
      try {
        const subjects = await subjectService.getAll({ suppressUnauthorizedEvent: true }).catch(() => null);

        if (isMounted && subjects?.length) {
          setStats((prev) => ({
            ...prev,
            subjects: subjects.length,
          }));
        }
      } catch {
        // Silently use realistic target dataset on failure
      }
    }

    loadStats();

    return () => {
      isMounted = false;
    };
  }, []);

  const statItems = [
    {
      icon: BookOpen,
      count: stats.subjects,
      label: 'Subjects',
      desc: 'Carefully structured technical domains',
    },
    {
      icon: Layers,
      count: stats.topics,
      label: 'Topics',
      desc: 'Sequential bite-sized concept units',
    },
    {
      icon: FileCode,
      count: stats.resources,
      label: 'Learning Resources',
      desc: 'Curated docs, articles, and guides',
    },
    {
      icon: Award,
      count: stats.questions,
      label: 'Practice Questions',
      desc: 'Targeted active recall assessments',
    },
  ];

  return (
    <section className="lx-stats-section" aria-label="Platform Statistics">
      <div className="lx-container">
        <div className="lx-stats-grid">
          {statItems.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div key={idx} className="lx-stat-card">
                <div className="lx-stat-top">
                  <div className="lx-stat-icon-wrapper">
                    <Icon size={20} />
                  </div>
                </div>
                <div className="lx-stat-number">{item.count}</div>
                <div className="lx-stat-label">{item.label}</div>
                <p className="lx-stat-desc">{item.desc}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
