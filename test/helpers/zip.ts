/** A zip of empty files with these names (stored), localNames being those written before the data */
export function makeZip(names: readonly string[], localNames = names): Buffer {
    const locals: Buffer[] = [];
    const directory: Buffer[] = [];
    let offset = 0;
    names.forEach((name, index) => {
        const localName = Buffer.from(localNames[index] ?? name);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(localName.length, 26);
        locals.push(local, localName);

        const entryName = Buffer.from(name);
        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50, 0);
        entry.writeUInt16LE(entryName.length, 28);
        entry.writeUInt32LE(offset, 42);
        directory.push(entry, entryName);
        offset += local.length + localName.length;
    });
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(names.length, 8);
    end.writeUInt16LE(names.length, 10);
    end.writeUInt32LE(Buffer.concat(directory).length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, ...directory, end]);
}
