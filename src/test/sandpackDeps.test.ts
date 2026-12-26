import { describe, expect, it } from 'vitest';
import {
  extractRootPackageName,
  parseMissingDependencyFromError,
  resolveSandpackDependencies,
} from '@/components/ai/SandpackPreviewPanel';

describe('Sandpack auto-dependency resolver', () => {
  it('resolves react-icons/fa to react-icons ^5.3.0 and scoped packages cleanly', () => {
    const files = {
      '/App.tsx': `
        import React from 'react';
        import ReactDOM from 'react-dom/client';
        import { FaPlay, FaPause } from 'react-icons/fa';
        import * as Dialog from '@radix-ui/react-dialog/dist';
        import { motion } from 'framer-motion';
        import clsx from 'clsx';
        import './styles.css';
        import Header from './components/Header';
        import { api } from '@/lib/api';
        export default function App() { return <Header />; }
      `,
    };

    const deps = resolveSandpackDependencies(files);
    expect(deps['react-icons']).toBe('^5.3.0');
    expect(deps['lucide-react']).toBe('^0.460.0');
    expect(deps['framer-motion']).toBe('^11.0.0');
    expect(deps['clsx']).toBe('^2.1.1');
    expect(deps['@radix-ui/react-dialog']).toBe('latest');
    expect(deps['react']).toBeUndefined();
    expect(deps['react-dom']).toBeUndefined();
    expect(deps['./styles.css']).toBeUndefined();
    expect(deps['./components/Header']).toBeUndefined();
    expect(deps['@/lib/api']).toBeUndefined();
  });

  it('extracts root package names and parses DependencyNotFoundError messages', () => {
    expect(extractRootPackageName('react-icons/fa')).toBe('react-icons');
    expect(extractRootPackageName('@radix-ui/react-dialog/sub')).toBe('@radix-ui/react-dialog');
    expect(extractRootPackageName('./local')).toBeNull();
    expect(extractRootPackageName('react')).toBeNull();

    expect(
      parseMissingDependencyFromError("Could not find dependency: 'react-icons/fa'")
    ).toBe('react-icons');
    expect(
      parseMissingDependencyFromError("DependencyNotFoundError: Could not find 'recharts'")
    ).toBe('recharts');
  });
});
